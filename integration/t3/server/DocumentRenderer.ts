import { ProjectQuestion } from "./TexDependencies.ts";
import { packageMounts } from "./TexPackages.ts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import type { DocumentBuild, Original } from "@paperkite/contracts/documents";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const writer = (extension: "docx" | "odt") =>
  `cat > input.${extension} && /usr/lib/libreoffice/program/soffice --headless --norestore --nodefault --nolockcheck -env:UserInstallation=file:///tmp/office --convert-to pdf --outdir /tmp input.${extension}`;

const pdfTex =
  "pdflatex -no-shell-escape -no-parse-first-line -halt-on-error -interaction=batchmode";
const xeTex =
  "xelatex -no-shell-escape -no-parse-first-line -halt-on-error -interaction=batchmode -no-pdf";
const unpack =
  "cat > project.zip && unzip -qq project.zip -d project && cd project && mkdir /tmp/.fonts && find . -type f \\( -iname '*.ttf' -o -iname '*.otf' \\) -exec cp --parents -t /tmp/.fonts/ {} +";
const maps = `mkdir /tmp/maps && cat "$(kpsewhich pdftex.map)" $(find /tmp/packages -name '*.map') > /tmp/maps/pdftex.map && export TEXFONTMAPS=/tmp/maps:`;

function conversion(format: Original["format"], build?: DocumentBuild) {
  if (format === "odt" || format === "docx") return writer(format);
  const setup = build?.packages.length ? maps + " && " : "";
  if (format === "tex")
    return (
      setup +
      "cat > input.tex && " +
      (build?.engine === "xelatex"
        ? `${xeTex} input.tex && ${xeTex} input.tex && xdvipdfmx -q -o input.pdf input.xdv`
        : `${pdfTex} input.tex && ${pdfTex} input.tex`)
    );
  if (build?.engine === "script")
    return (
      setup +
      unpack +
      ' && entry=$(cat paperkite-entry) && output="${entry%.*}.pdf" && rm -f "$output" && /bin/sh build.sh "$entry" && { test -s paperkite-main.pdf || mv "$output" paperkite-main.pdf; }'
    );
  const engine = build
    ? build.engine === "xelatex"
      ? "true"
      : "false"
    : "test -f paperkite-xe.tex";
  return (
    setup +
    unpack +
    " && { test ! -f paperkite-xe.tex || mv paperkite-xe.tex paperkite-main.tex; } && " +
    `if ${engine}; then ${xeTex} paperkite-main.tex && ${xeTex} paperkite-main.tex && xdvipdfmx -q -o paperkite-main.pdf paperkite-main.xdv; ` +
    `else ${pdfTex} paperkite-main.tex && ${pdfTex} paperkite-main.tex; fi`
  );
}

// Custom scripts additionally require a bounded cgroup. Never fall back to an
// unrestricted process when the service manager or the namespace is unavailable.
export const isolated = (
  image: string,
  command: string,
  bytes: Uint8Array | readonly Uint8Array[],
  kind: "document" | "package" = "document",
  build?: DocumentBuild,
  userId?: number,
) =>
  ChildProcess.make(
    build?.engine === "script" ? "/usr/bin/systemd-run" : "/usr/bin/prlimit",
    [
      ...(build?.engine === "script"
        ? [
            "--user",
            "--scope",
            "--expand-environment=no",
            "--quiet",
            "-p",
            "MemoryMax=512M",
            "-p",
            "TasksMax=32",
            "-p",
            "CPUQuota=100%",
            "-p",
            "RuntimeMaxSec=22s",
            "--",
            "/usr/bin/prlimit",
          ]
        : []),
      "--as=1610612736",
      kind === "package" ? "--fsize=134217728" : "--fsize=25165824",
      kind === "package" ? "--cpu=45" : "--cpu=15",
      "--nofile=256",
      "--core=0",
      "--",
      "/usr/bin/bwrap",
      "--unshare-all",
      "--unshare-user",
      "--disable-userns",
      "--die-with-parent",
      "--new-session",
      "--cap-drop",
      "ALL",
      "--clearenv",
      "--ro-bind",
      image,
      "/",
      "--dev",
      "/dev",
      "--proc",
      "/proc",
      "--size",
      kind === "package" ? "536870912" : "134217728",
      "--tmpfs",
      "/tmp",
      ...packageMounts(image, build?.packages ?? []),
      "--chdir",
      "/tmp",
      "--setenv",
      "HOME",
      "/tmp",
      "--setenv",
      "PATH",
      "/usr/bin:/bin",
      "--setenv",
      "LANG",
      "C.UTF-8",
      "--setenv",
      "SAL_USE_VCLPLUGIN",
      "svp",
      "--setenv",
      "openin_any",
      "p",
      "--setenv",
      "openout_any",
      "p",
      "/bin/sh",
      "-c",
      command,
    ],
    {
      ...(userId !== undefined
        ? { env: { PATH: "/usr/bin:/bin", XDG_RUNTIME_DIR: "/run/user/" + userId } }
        : {}),
      stdin: {
        stream: bytes instanceof Uint8Array ? Stream.make(bytes) : Stream.fromIterable(bytes),
      },
      forceKillAfter: "1 second",
    },
  );

// Only probe known distribution files after TeX actually reports a missing style.
// No uploaded filename is interpolated into the command.
export const missingStyles = Effect.fn("DocumentRenderer.missingStyles")(
  function* (image: string, styles: ReadonlySet<string>, build?: DocumentBuild) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const command =
      'for f in cmbright.sty fontawesome5.sty libertine.sty mweights.sty; do kpsewhich "$f" >/dev/null || echo "$f"; done';
    const lines = yield* spawner.lines(
      isolated(image, command, new Uint8Array(), "document", build),
    );
    return lines.filter((file) => styles.has(file));
  },
  Effect.timeout("5 seconds"),
  Effect.orElseSucceed(() => [] as string[]),
);

// Writer can silently substitute a font. Probe the same isolated image, never the host.
export const unavailableFonts = Effect.fn("DocumentRenderer.unavailableFonts")(
  function* (image: string | undefined, fonts: readonly string[]) {
    if (!fonts.length) return [];
    if (!image) return null;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner.spawn(isolated(image, "fc-list : family", new Uint8Array()));
    let size = 0;
    const [code, output] = yield* Effect.all(
      [
        child.exitCode,
        child.stdout.pipe(
          Stream.takeUntil((chunk) => (size += chunk.length) > 1024 * 1024),
          Stream.mkUint8Array,
        ),
        Stream.runDrain(child.stderr),
      ],
      { concurrency: "unbounded" },
    );
    if (code !== 0 || !size || size > 1024 * 1024) return null;
    const available = new Set(
      new TextDecoder()
        .decode(output)
        .toLowerCase()
        .split(/[,\n]/)
        .map((s) => s.trim()),
    );
    return fonts.filter((name) => !available.has(name.trim().toLowerCase()));
  },
  Effect.scoped,
  Effect.timeout("5 seconds"),
  Effect.orElseSucceed(() => null),
);

// Read only the page count of the checked PDF, once, in the renderer sandbox.
// Older proofs and missing metadata must not block a template release.
export const proofPageCount = Effect.fn("DocumentRenderer.proofPageCount")(
  function* (image: string, data: string) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const [value] = yield* spawner.lines(
      isolated(image, "pdfinfo - | awk '/^Pages:/ {print $2; exit}'", Buffer.from(data, "base64")),
    );
    const count = Number(value);
    return Number.isSafeInteger(count) && count > 0 ? count : null;
  },
  Effect.timeout("5 seconds"),
  Effect.orElseSucceed(() => null),
);

export const rendererVersion = Effect.fn("DocumentRenderer.version")(
  function* (image: string, engine: DocumentBuild["engine"]) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const command =
      engine === "writer"
        ? "/usr/lib/libreoffice/program/soffice --version | head -1"
        : engine === "script"
          ? "pdflatex --version | head -1; xelatex --version | head -1"
          : engine === "xelatex"
            ? "xelatex --version | head -1"
            : "pdflatex --version | head -1";
    const version = (yield* spawner.lines(
      isolated(image, command + "; pdftocairo -v 2>&1 | head -1", new Uint8Array()),
    )).filter(Boolean);
    if (version.length !== (engine === "script" ? 3 : 2) || version.join(" / ").length > 256)
      return yield* Effect.fail("renderer" as const);
    return version.join(" / ");
  },
  Effect.timeout("5 seconds"),
  Effect.mapError(() => "renderer" as const),
);

const readPdf = Effect.fn("DocumentRenderer.readPdf")(function* (
  command: ReturnType<typeof isolated>,
  diagnostics: boolean,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(command);
  let size = 0;
  const [code, pdf, errors] = yield* Effect.all(
    [
      child.exitCode,
      child.stdout.pipe(
        Stream.takeUntil((chunk) => (size += chunk.length) > 12 * 1024 * 1024),
        Stream.mkUint8Array,
      ),
      child.stderr.pipe(
        Stream.map((chunk) => chunk.subarray(0, 2048)),
        Stream.take(4),
        Stream.mkUint8Array,
      ),
    ],
    { concurrency: "unbounded" },
  );
  if (code !== 0 && diagnostics) {
    // Surface only a bounded dependency name, never the TeX log or source text.
    const message = new TextDecoder().decode(errors.subarray(0, 2048));
    const file = /File .([\p{L}\p{N}_ ./-]{1,240}). not found/u.exec(message)?.[1];
    const font =
      /font "([\p{L}\p{N}_ .-]{1,120})" cannot be found/u.exec(message)?.[1] ??
      /Font ([\w.-]{1,120}) at \d+ not found/.exec(message)?.[1];
    if (file || font)
      return yield* new ProjectQuestion({
        main: null,
        roots: [],
        files: [],
        missing: [file ?? font!],
      });
  }
  if (
    code !== 0 ||
    pdf.length > 12 * 1024 * 1024 ||
    Buffer.from(pdf.subarray(0, 5)).toString() !== "%PDF-"
  )
    return yield* Effect.fail("renderer" as const);
  return pdf;
}, Effect.scoped);

// Repaint every output. A script has no access to the second namespace, so
// even a crafted build output must pass the same PDF conversion as other files.
export const renderDocument = Effect.fn("DocumentRenderer.render")(function* (
  image: string | undefined,
  format: Original["format"],
  bytes: Uint8Array,
  build?: DocumentBuild,
) {
  if (!image) return yield* Effect.fail("renderer" as const);
  const script = build?.engine === "script";
  const userId = script ? yield* HostProcess.UserId : undefined;
  if (script && (format !== "zip" || userId === undefined))
    return yield* Effect.fail("renderer" as const);
  const input = format === "zip" ? "project/paperkite-main.pdf" : "input.pdf";
  const diagnostics =
    format === "zip" || format === "tex"
      ? " || { grep -h -E 'File .+ not found|font .+ cannot be found|Font .+ at [0-9]+ not found' input.log project/*.log 2>/dev/null | head -c 2048 >&2; exit 1; }"
      : "";
  const repaint = `pdftocairo -pdf ${input} output.pdf >/dev/null 2>&1 && cat output.pdf`;
  const result = yield* readPdf(
    isolated(
      image,
      "(" +
        conversion(format, build) +
        `) >/dev/null 2>&1${diagnostics} && ` +
        (script ? "cat " + input : repaint),
      bytes,
      "document",
      build,
      userId,
    ),
    !!diagnostics,
  );
  const pdf = script
    ? yield* readPdf(
        isolated(image, "pdftocairo -pdf - output.pdf >/dev/null 2>&1 && cat output.pdf", result),
        false,
      )
    : result;
  return Buffer.from(pdf).toString("base64");
});
