import {
  maxFileBytes,
  maxFilePages,
  pageNumbers,
  type Attachment,
  type AttachmentRequest,
  type AttachmentResult,
} from "@paperkite/contracts/attachments";
import { makeAttachmentStore } from "@paperkite/core/AttachmentStore";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import { ChildProcessSpawner } from "effect/process";
import { isolated } from "./DocumentRenderer.ts";

export class Attachments extends Context.Service<
  Attachments,
  {
    readonly execute: (request: AttachmentRequest) => Effect.Effect<AttachmentResult>;
  }
>()("t3/paperkite/integration/Attachments") {}

const maxOutput = 16 * 1024 * 1024;
const invalid = Effect.fail("invalid" as const);
const limit = Effect.fail("limit" as const);
const unavailable = Effect.fail("renderer" as const);

const runTool = Effect.fn("Attachments.runTool")(
  function* (image: string | undefined, command: string, bytes: Uint8Array) {
    if (!image) return yield* unavailable;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner.spawn(isolated(image, command, bytes));
    let size = 0;
    const [code, output] = yield* Effect.all(
      [
        child.exitCode,
        child.stdout.pipe(
          Stream.takeUntil((chunk) => (size += chunk.length) > maxOutput),
          Stream.mkUint8Array,
        ),
        Stream.runDrain(child.stderr),
      ],
      { concurrency: "unbounded" },
    );
    if (code === 11 || size > maxOutput) return yield* limit;
    if (code === 10) return yield* invalid;
    if (code !== 0 || !size) return yield* unavailable;
    return Buffer.from(output);
  },
  Effect.scoped,
  Effect.timeout("25 seconds"),
  Effect.mapError((error) => (typeof error === "string" ? error : ("renderer" as const))),
);

// Filenames, metadata and user-entered ranges never enter the shell. Check every page
// in the same disposable renderer used for CVs before persisting the original.
const inspectPdf = `set -e
cat > scan.pdf
pdfinfo scan.pdf > info || exit 10
grep -Eq '^Encrypted:[[:space:]]+no$' info || exit 10
pages=$(awk '/^Pages:/{print $2}' info)
test "$pages" -ge 1 || exit 10
test "$pages" -le ${maxFilePages} || exit 11
pdftocairo -png -scale-to 32 scan.pdf check >/dev/null || exit 10
printf '%s' "$pages"`;

// The renderer includes graphicx and Poppler. Decode a fixed one-image document,
// keeping both the parser and the decoded pixels out of the server process.
function inspectImage(extension: "jpg" | "png") {
  return String.raw`set -e
cat > scan.${extension}
printf '%s\n' '\documentclass{article}\usepackage{graphicx}\begin{document}\includegraphics[width=100pt]{scan.${extension}}\end{document}' > probe.tex
pdflatex -no-shell-escape -no-parse-first-line -halt-on-error -interaction=batchmode probe.tex >/dev/null || exit 10
pixels=$(pdfimages -list probe.pdf | awk '$3=="image"{print $4*$5;exit}')
test "$pixels" -ge 1 || exit 10
test "$pixels" -le 24000000 || exit 11
pdftocairo -png -singlefile -scale-to 64 probe.pdf thumb 2>errors || exit 10
test ! -s errors || exit 10
printf '1'`;
}

function extractPages(numbers: readonly number[]) {
  const groups: { start: number; end: number }[] = [];
  for (const n of numbers) {
    const last = groups.at(-1);
    if (last && last.end + 1 === n) last.end = n;
    else groups.push({ start: n, end: n });
  }
  // Repaint just the requested pages. No references to skipped pages or embedded files.
  const commands = groups.map(
    ({ start, end }, i) => `pdftocairo -pdf -f ${start} -l ${end} scan.pdf part${i}.pdf`,
  );
  const merge =
    groups.length === 1
      ? "cat part0.pdf"
      : `pdfunite ${groups.map((_, i) => "part" + i + ".pdf").join(" ")} result.pdf && cat result.pdf`;
  return ["set -e", "cat > scan.pdf", ...commands, merge].join("\n");
}

function detectFormat(name: string, bytes: Buffer): Attachment["format"] | null {
  if (/\.pdf$/i.test(name) && bytes.toString("latin1", 0, 5) === "%PDF-") return "pdf";
  if (
    /\.png$/i.test(name) &&
    bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
    bytes.subarray(-8).toString("hex") === "49454e44ae426082"
  )
    return "png";
  if (
    /\.jpe?g$/i.test(name) &&
    bytes.subarray(0, 3).toString("hex") === "ffd8ff" &&
    bytes.subarray(-2).toString("hex") === "ffd9"
  )
    return "jpeg";
  return null;
}

export const layer = Layer.effect(
  Attachments,
  Effect.gen(function* () {
    const store = yield* makeAttachmentStore;
    const env = yield* HostProcess.Environment;
    const path = yield* Path.Path;
    const image = env.PAPERKITE_ROOT
      ? path.join(env.PAPERKITE_ROOT, ".local/t3/document-renderer")
      : undefined;
    const gate = yield* Semaphore.make(2);
    const process = Effect.fn("Attachments.process")(function* (request: AttachmentRequest) {
      if (request.action === "list") return yield* store.list(request.applicationId);
      if (request.action === "read") {
        const file = yield* store.read(request.applicationId, request.id);
        const pages = pageNumbers(request.pages, file.pageCount);
        if (!pages || (request.pages.trim() && file.format !== "pdf"))
          return yield* Effect.fail("pages" as const);
        const bytes = request.pages.trim()
          ? yield* runTool(image, extractPages(pages), file.data)
          : Buffer.from(file.data);
        return { type: "file", data: bytes.toString("base64") } as const;
      }
      if (request.action === "upload") {
        const { id, applicationId, name, revision } = request;
        const data = Buffer.from(request.data, "base64");
        if (data.length > maxFileBytes) return yield* limit;
        const format = detectFormat(name, data);
        if (!format || data.toString("base64") !== request.data) return yield* invalid;
        const check =
          format === "pdf" ? inspectPdf : inspectImage(format === "png" ? "png" : "jpg");
        const pageCount = Number((yield* runTool(image, check, data)).toString());
        if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > maxFilePages)
          return yield* invalid;
        const digest = Buffer.from(
          yield* Effect.promise(() => crypto.subtle.digest("SHA-256", data)),
        ).toString("hex");
        yield* store.upload(
          { id, applicationId, name, format, size: data.length, pageCount, digest, data },
          revision,
          applicationId ? "other" : request.category,
        );
      } else if (request.action === "delete") yield* store.remove(request.id, request.revision);
      else if (request.action === "edit") yield* store.edit(request);
      else yield* store.change(request);
      return { type: "saved" } as const;
    });
    const services = yield* Effect.context<Effect.Services<ReturnType<typeof process>>>();
    return Attachments.of({
      execute: (request) =>
        process(request).pipe(
          Effect.provide(services),
          gate.withPermits(1),
          Effect.catch((error) =>
            Effect.succeed<AttachmentResult>({
              type: "error",
              reason: typeof error === "string" ? error : "storage",
            }),
          ),
        ),
    });
  }),
);
