import type { Original } from "@paperkite/contracts/documents";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const writer = (extension: "docx" | "odt") =>
  `cat > input.${extension} && /usr/lib/libreoffice/program/soffice --headless --norestore --nodefault --nolockcheck -env:UserInstallation=file:///tmp/office --convert-to pdf --outdir /tmp input.${extension}`;

const convert = {
  docx: writer("docx"),
  odt: writer("odt"),
  tex: "cat > input.tex && pdflatex -no-shell-escape -halt-on-error -interaction=batchmode input.tex && pdflatex -no-shell-escape -halt-on-error -interaction=batchmode input.tex",
};

// Only the immutable tool image and stdin enter the namespace. Repaint the pages to drop PDF actions and attachments.
export const renderDocument = Effect.fn("DocumentRenderer.render")(function* (
  image: string,
  format: Original["format"],
  bytes: Uint8Array,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(
    ChildProcess.make(
      "/usr/bin/prlimit",
      [
        "--as=1610612736",
        "--fsize=25165824",
        "--cpu=15",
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
        "134217728",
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
        "(" +
          convert[format] +
          ") >/dev/null 2>&1 && pdftocairo -pdf input.pdf output.pdf >/dev/null 2>&1 && cat output.pdf",
      ],
      { stdin: { stream: Stream.make(bytes) }, forceKillAfter: "1 second" },
    ),
  );
  let size = 0;
  const [code, pdf] = yield* Effect.all(
    [
      child.exitCode,
      child.stdout.pipe(
        Stream.takeUntil((chunk) => (size += chunk.length) > 12 * 1024 * 1024),
        Stream.mkUint8Array,
      ),
      Stream.runDrain(child.stderr),
    ],
    { concurrency: "unbounded" },
  );
  if (
    code !== 0 ||
    pdf.length > 12 * 1024 * 1024 ||
    Buffer.from(pdf.subarray(0, 5)).toString() !== "%PDF-"
  )
    return yield* Effect.fail("renderer" as const);
  return Buffer.from(pdf).toString("base64");
});
