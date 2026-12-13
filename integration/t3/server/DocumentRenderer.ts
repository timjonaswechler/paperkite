import { ProjectQuestion } from "./TexDependencies.ts";
import type { Original } from "@paperkite/contracts/documents";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const writer = (extension: "docx" | "odt") =>
  `cat > input.${extension} && /usr/lib/libreoffice/program/soffice --headless --norestore --nodefault --nolockcheck -env:UserInstallation=file:///tmp/office --convert-to pdf --outdir /tmp input.${extension}`;

const pdfTex =
  "pdflatex -no-shell-escape -no-parse-first-line -halt-on-error -interaction=batchmode";
const xeTex =
  "xelatex -no-shell-escape -no-parse-first-line -halt-on-error -interaction=batchmode -no-pdf";
const project = [
  "cat > project.zip && unzip -qq project.zip -d project && cd project",
  "if test -f paperkite-xe.tex; then " +
    `${xeTex} paperkite-xe.tex && ${xeTex} paperkite-xe.tex && xdvipdfmx -q -o paperkite-main.pdf paperkite-xe.xdv; ` +
    `else ${pdfTex} paperkite-main.tex && ${pdfTex} paperkite-main.tex; fi`,
].join(" && ");

const convert = {
  docx: writer("docx"),
  odt: writer("odt"),
  tex: `cat > input.tex && ${pdfTex} input.tex && ${pdfTex} input.tex`,
  zip: project,
};

// Only the immutable tool image and stdin enter the namespace.
export const isolated = (
  image: string,
  command: string,
  bytes: Uint8Array | readonly Uint8Array[],
  kind: "document" | "package" = "document",
) =>
  ChildProcess.make(
    "/usr/bin/prlimit",
    [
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
      stdin: {
        stream: bytes instanceof Uint8Array ? Stream.make(bytes) : Stream.fromIterable(bytes),
      },
      forceKillAfter: "1 second",
    },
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

// Repaint the pages to drop PDF actions and attachments.
export const renderDocument = Effect.fn("DocumentRenderer.render")(function* (
  image: string | undefined,
  format: Original["format"],
  bytes: Uint8Array,
) {
  if (!image) return yield* Effect.fail("renderer" as const);
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const input = format === "zip" ? "project/paperkite-main.pdf" : "input.pdf";
  const diagnostics =
    format === "zip" || format === "tex"
      ? " || { grep -h -E 'File .+ not found|font .+ cannot be found|Font .+ at [0-9]+ not found' input.log project/paperkite-main.log project/paperkite-xe.log 2>/dev/null | head -c 2048 >&2; exit 1; }"
      : "";
  const child = yield* spawner.spawn(
    isolated(
      image,
      "(" +
        convert[format] +
        `) >/dev/null 2>&1${diagnostics} && pdftocairo -pdf ${input} output.pdf >/dev/null 2>&1 && cat output.pdf`,
      bytes,
    ),
  );
  let size = 0;
  const [code, pdf, errors] = yield* Effect.all(
    [
      child.exitCode,
      child.stdout.pipe(
        Stream.takeUntil((chunk) => (size += chunk.length) > 12 * 1024 * 1024),
        Stream.mkUint8Array,
      ),
      child.stderr.pipe(Stream.take(4), Stream.mkUint8Array),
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
  return Buffer.from(pdf).toString("base64");
});
