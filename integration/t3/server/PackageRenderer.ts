import { pageNumbers } from "@paperkite/contracts/attachments";
import type { PackageOutput, PackageSource } from "@paperkite/contracts/packages";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { ChildProcessSpawner } from "effect/process";
import { isolated } from "./DocumentRenderer.ts";

export type Input = { source: PackageSource; bytes: Uint8Array };
const renderer = Effect.fail("renderer" as const);
const invalid = Effect.fail("pages" as const);
const maxIntermediate = 96 * 1024 * 1024;
const run = Effect.fn("PackageRenderer.run")(
  function* (image: string, command: string, inputs: readonly Uint8Array[]) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner.spawn(isolated(image, command, inputs, "package"));
    let size = 0;
    const [code, output] = yield* Effect.all(
      [
        child.exitCode,
        child.stdout.pipe(
          Stream.takeUntil((chunk) => (size += chunk.length) > maxIntermediate),
          Stream.mkUint8Array,
        ),
        Stream.runDrain(child.stderr),
      ],
      { concurrency: "unbounded" },
    );
    if (code === 11 || size > maxIntermediate) return yield* Effect.fail("limit" as const);
    if (code === 12) return yield* invalid;
    if (code !== 0) return yield* renderer;
    const bytes = Buffer.from(output.buffer, output.byteOffset, output.byteLength);
    const newline = bytes.indexOf(10);
    const count = Number(bytes.toString("ascii", 0, newline));
    if (
      newline < 1 ||
      !Number.isInteger(count) ||
      count <= 0 ||
      bytes.toString("latin1", newline + 1, newline + 6) !== "%PDF-"
    )
      return yield* renderer;
    return { bytes: bytes.subarray(newline + 1), count };
  },
  Effect.scoped,
  Effect.timeout("55 seconds"),
  Effect.mapError((error) => (typeof error === "string" ? error : ("renderer" as const))),
);

function imageFile(i: number, ext: "png" | "jpeg") {
  const tex = String.raw`\documentclass[a4paper]{article}\usepackage[margin=8mm]{geometry}\usepackage{graphicx}\begin{document}\pagestyle{empty}\vspace*{\fill}\noindent\makebox[\linewidth]{\includegraphics[width=\linewidth,height=.95\textheight,keepaspectratio]{i${i}.${ext}}}\vspace*{\fill}\end{document}`;
  return `printf '%s\\n' '${tex}' > i${i}.tex
pdflatex -no-shell-escape -no-parse-first-line -halt-on-error -interaction=batchmode i${i}.tex >/dev/null`;
}

// Only server-chosen file slots and integers cross into the command. Read exact
// lengths from stdin so even a large selection needs no second copy or host files.
export const composePdf = Effect.fn("PackageRenderer.compose")(function* (
  image: string,
  output: PackageOutput,
  inputs: ReadonlyMap<string, Input>,
) {
  const commands = ["set -e"];
  const chunks: Uint8Array[] = [];
  const slots = new Map<string, number>();
  const order: string[] = [];
  for (const part of output.parts) {
    const input = inputs.get(part.key);
    if (!input) return yield* Effect.fail("conflict" as const);
    const { source, bytes } = input;
    let i = slots.get(part.key);
    if (i === undefined) {
      i = chunks.length;
      chunks.push(bytes);
      slots.set(part.key, i);
      const ext = source.format === "png" ? "png" : source.format === "jpeg" ? "jpeg" : "pdf";
      commands.push(`dd iflag=fullblock bs=${bytes.length} count=1 of=i${i}.${ext} status=none`);
      if (ext !== "pdf") commands.push(imageFile(i, ext));
    }
    const pages = pageNumbers(part.pages, source.pageCount ?? 100);
    if (!pages) return yield* invalid;
    order.push(`i${i}.pdf ${part.pages.trim() ? pages.join(",") : "1-z"}`);
  }
  // Start with an empty catalog. Repaint only included pages, dropping actions,
  // file attachments, source metadata and any indirect references to other pages.
  commands.push(
    `qpdf --warning-exit-0 --empty --pages ${order.join(" ")} -- ordered.pdf || exit 12`,
    "n=$(qpdf --show-npages ordered.pdf)",
    'test "$n" -le 500 || exit 11',
    "pdftocairo -pdf -origpagesizes ordered.pdf output.pdf",
    'test "$(qpdf --show-npages output.pdf)" = "$n"',
    'printf "%s\\n" "$n"',
    "cat output.pdf",
  );
  return yield* run(image, commands.join("\n"), chunks);
});

// Downsample images, never rasterize a whole text page. Always work from the
// uncompressed composition, not a previous lossy pass.
export const reducePdf = Effect.fn("PackageRenderer.reduce")(function* (
  image: string,
  original: Uint8Array,
  dpi: number,
) {
  const command = `set -e
cat > input.pdf
gs -q -dSAFER -dBATCH -dNOPAUSE -sDEVICE=pdfwrite -dAutoRotatePages=/None -dCompatibilityLevel=1.6 -dDetectDuplicateImages=true -dSubsetFonts=true -dCompressFonts=true -dPassThroughJPEGImages=false -dDownsampleColorImages=true -dColorImageDownsampleType=/Bicubic -dColorImageResolution=${dpi} -dColorImageDownsampleThreshold=1.1 -dAutoFilterColorImages=false -dColorImageFilter=/DCTEncode -dDownsampleGrayImages=true -dGrayImageDownsampleType=/Bicubic -dGrayImageResolution=${dpi} -dGrayImageDownsampleThreshold=1.1 -dAutoFilterGrayImages=false -dGrayImageFilter=/DCTEncode -dDownsampleMonoImages=true -dMonoImageResolution=${Math.max(200, dpi * 2)} -sOutputFile=output.pdf input.pdf >/dev/null
qpdf --show-npages output.pdf
cat output.pdf`;
  return yield* run(image, command, [original]);
});
