import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { installPackages } from "./TexPackages.ts";
import type { DocumentBuild, Original } from "@paperkite/contracts/documents";
import { checkMappings } from "@paperkite/core/Documents";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { ChildProcessSpawner } from "effect/process";
import { isolated, missingStyles, renderDocument } from "./DocumentRenderer.ts";
import { readSource } from "./DocumentSource.ts";
import JSZip from "jszip";
import { ProjectQuestion } from "./TexDependencies.ts";

// CI reads only the redistributable fixtures. The local PDF run also checks the pinned downloads.
const root = process.env.PAPERKITE_CV_ROOT;
const folder = new URL("./testing/cv/", import.meta.url);
const applicant = { source: "name", label: "Name", replacement: "Lea Berger" } as const;
type Sample = {
  file: string;
  match: string;
  retained: string;
  pages?: number;
  missingDependency?: string;
  local?: boolean;
  field?: { source: "education"; label: string; replacement: string };
};

const german: Sample[] = [
  { file: "wortwuchs.docx", match: "Max Mustermann", retained: "Praktische Erfahrung", pages: 1 },
  { file: "wortwuchs.odt", match: "Max Mustermann", retained: "Praktische Erfahrung", pages: 1 },
  { file: "cvlotse.odt", match: "Lea Beispiel", retained: "Musterhandel", pages: 1 },
  {
    file: "bibel.odt",
    match: "Name der Schule",
    retained: "Ort der Schule",
    pages: 3,
    field: { source: "education", label: "Ausbildung", replacement: "Schule am Hafen" },
  },
];
const samples: Sample[] = [
  { file: "xfer.odt", match: "Ime Prezime", retained: "Software Engineering Intern", pages: 2 },
  { file: "jake.tex", match: "Jake Ryan", retained: "Southwestern University", pages: 1 },
  { file: "classic.docx", match: "Rachel Bennett", retained: "Summit Supply Group", pages: 1 },
  { file: "phd.docx", match: "Elena Marchetti", retained: "Urban inequality", pages: 2 },
  { file: "harvard.docx", match: "First name Last name", retained: "University Name", pages: 1 },
  { file: "modern.docx", match: "Emma Carter", retained: "Professional Summary", pages: 1 },
  { file: "columns.docx", match: "Emma R. Clarke", retained: "TechNova" },
  {
    file: "xfer-clean.odt",
    match: "Ime Prezime",
    retained: "Software Engineering Intern",
    pages: 2,
  },
  {
    file: "xfer.tex",
    match: "Ime Prezime",
    retained: "Software Engineering Intern",
    missingDependency: "tcrm1000",
  },
  {
    file: "coles.tex",
    match: "JOHN DOE",
    retained: "University Name",
    missingDependency: "tcrm0900",
  },
  {
    file: "libre.tex",
    match: "John Doe",
    retained: "Some Contest",
    missingDependency: "cmbright.sty",
  },
  {
    file: "xfer-control.tex",
    match: "Ime Prezime",
    retained: "Software Engineering Intern",
    pages: 1,
  },
  { file: "coles-control.tex", match: "JOHN DOE", retained: "University Name", pages: 1 },
  { file: "jake-control.tex", match: "Jake Ryan", retained: "Southwestern University", pages: 1 },
  ...(root ? german.map((sample) => ({ ...sample, local: true })) : []),
];

const load = Effect.fn("CvSamples.load")(function* (file: string, local = false) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const source = local
    ? path.join(root!, ".local/t3/cv-corpus/german", file)
    : yield* path.fromFileUrl(new URL(file, folder));
  const bytes = yield* fs.readFile(source);
  if (local) {
    const hashes = yield* fs.readFileString(
      yield* path.fromFileUrl(new URL("german.sha256", folder)),
    );
    const digest = yield* Effect.promise(() =>
      crypto.subtle.digest("SHA-256", Uint8Array.from(bytes)),
    );
    expect(hashes.split("\n")).toContain(Buffer.from(digest).toString("hex") + "  " + file);
  }
  const format = file.endsWith(".tex") ? "tex" : file.endsWith(".odt") ? "odt" : "docx";
  return { format, data: Buffer.from(bytes).toString("base64") } satisfies Original;
});

const renderPdf = Effect.fn("CvSamples.renderPdf")(
  function* (image: string, format: Original["format"], bytes: Uint8Array, build?: DocumentBuild) {
    return yield* renderDocument(image, format, bytes, build);
  },
  Effect.scoped,
  Effect.timeout("25 seconds"),
);

const extract = Effect.fn("CvSamples.pdfText")(
  function* (image: string, pdf: string) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner.spawn(
      isolated(image, "pdftotext -layout - -", Buffer.from(pdf, "base64")),
    );
    const [code, data] = yield* Effect.all(
      [child.exitCode, Stream.mkUint8Array(child.stdout), Stream.runDrain(child.stderr)],
      { concurrency: "unbounded" },
    );
    expect(code).toBe(0);
    return new TextDecoder().decode(data);
  },
  Effect.scoped,
  Effect.timeout("10 seconds"),
);

it.live.each(samples)(
  "$file replaces a single mapping and preserves unrelated CV content",
  (sample) =>
    Effect.gen(function* () {
      const original = yield* load(sample.file, sample.local);
      const source = yield* Effect.promise(() => readSource(original, null));
      const { match, retained } = sample;
      const { source: key, label, replacement } = sample.field ?? applicant;
      const index = source.segments.findIndex((text) => text.includes(match));
      const mappings = [{ source: key, label, match, index }];
      expect(checkMappings(source.segments, mappings)).toBe(true);
      expect(source.segments.join(" ")).toContain(retained);
      const bytes = yield* Effect.promise(() =>
        source.populate(mappings, [{ key, label, entries: [replacement] }]),
      );
      const copy = { format: original.format, data: Buffer.from(bytes).toString("base64") };
      const reopened = yield* Effect.promise(() => readSource(copy, null));
      expect(reopened.segments).toEqual(
        source.segments.with(index, source.segments[index]!.replace(match, replacement)),
      );
      if (!root) return;
      const image = (yield* Path.Path).join(root, ".local/t3/document-renderer");
      const originalBytes = yield* Effect.promise(() => source.populate([], []));
      const rendered = yield* renderPdf(image, original.format, originalBytes).pipe(Effect.result);
      if (rendered._tag === "Failure") {
        expect(sample.missingDependency).toBeDefined();
        expect(rendered.failure).toBeInstanceOf(ProjectQuestion);
        expect(rendered.failure).toMatchObject({ missing: [sample.missingDependency] });
        yield* Console.warn(sample.file, "PDF unavailable, missing", sample.missingDependency);
        return;
      }
      const preview = yield* extract(image, rendered.success);
      const text = yield* extract(image, yield* renderPdf(image, original.format, bytes));
      const normalized = text.replace(/\s+/g, " ");
      expect(preview).toContain(match);
      expect(normalized).toBe(preview.replace(/\s+/g, " ").replace(match, replacement));
      expect(text.split("\f")).toHaveLength(preview.split("\f").length);
      expect(normalized).toContain(replacement);
      expect(normalized).not.toContain(match);
      expect(normalized).toContain(retained);
      const pages = text.split("\f").slice(0, -1);
      if (sample.file === "columns.docx" && pages.length === 2 && !pages[1]?.trim()) {
        yield* Console.warn(sample.file, "Extra page without extractable text");
      } else {
        expect(pages).toHaveLength(sample.pages ?? 1);
        for (const page of pages) expect(page.trim()).not.toBe("");
      }
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.live.each([
  { file: "dhik.tex", missing: ["Einstellungen/packages.tex", "Inhalt/3_Berufserfahrung.tex"] },
])("$file reports the current unresolved inputs", ({ file, missing }) =>
  Effect.gen(function* () {
    const original = yield* load(file);
    yield* Effect.promise(() =>
      expect(readSource(original, null)).rejects.toMatchObject({
        _tag: "ProjectQuestion",
        missing: expect.arrayContaining(missing),
      }),
    );
    if (root) yield* Console.warn(file, "Unresolved inputs", missing);
  }).pipe(Effect.provide(NodeServices.layer)),
);

// Explicit opt-in only. Real downloads use an empty disposable cache separate
// from both the ordinary regression run and the server's runtime directories.
if (root && process.env.PAPERKITE_CV_DOWNLOAD === "1") {
  it.live.each(["cm-super", "libre"])(
    "renders original CVs with verified TeX packages (%s)",
    (group) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const directory = yield* fs.makeTempDirectoryScoped({
          directory: path.join(root, ".local/t3"),
        });
        const image = path.join(directory, "renderer");
        yield* fs.symlink(path.join(root, ".local/t3/document-renderer"), image);
        for (const sample of samples.filter(
          (item) => item.missingDependency && (item.file === "libre.tex") === (group === "libre"),
        )) {
          const build: DocumentBuild = {
            engine: "pdflatex",
            release: "2025",
            packages:
              sample.file === "libre.tex"
                ? ["cmbright", "fontawesome5", "libertine"]
                : ["cm-super"],
          };
          yield* installPackages(image, build.packages);
          const original = yield* load(sample.file);
          const source = yield* Effect.promise(() => readSource(original, null));
          if (sample.file === "libre.tex") {
            expect((yield* missingStyles(image, source.styles)).toSorted()).toEqual([
              "cmbright.sty",
              "fontawesome5.sty",
              "libertine.sty",
            ]);
            expect(yield* missingStyles(image, source.styles, build)).toEqual([]);
          }
          const { match, retained } = sample;
          const index = source.segments.findIndex((text) => text.includes(match));
          const before = yield* Effect.promise(() => source.populate([], []));
          const after = yield* Effect.promise(() =>
            source.populate(
              [{ index, match, label: "Name", source: "name" }],
              [{ key: "name", label: "Name", entries: [applicant.replacement] }],
            ),
          );
          const text = (bytes: Uint8Array) =>
            renderPdf(image, "tex", bytes, build).pipe(
              Effect.flatMap((pdf) => extract(image, pdf)),
              Effect.map((value) => value.replace(/\s+/g, " ")),
            );
          const preview = yield* text(before);
          const result = yield* text(after);
          expect(preview).toContain(match);
          expect(result).toBe(preview.replace(match, applicant.replacement));
          expect(result).toContain(retained);
          yield* Console.info(sample.file, build.packages, "PDF verified");
        }
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
}

if (root) {
  it.live(
    "runs build.sh only when selected, accepts a generated input and repaints the result",
    () =>
      Effect.gen(function* () {
        const image = (yield* Path.Path).join(root, ".local/t3/document-renderer");
        const zip = new JSZip();
        zip.file(
          "resume.tex",
          "\\documentclass{article}\\begin{document}Hello \\input{generated}\\end{document}",
        );
        zip.file(
          "build.sh",
          'set -eu\ntest "$1" = resume.tex\ntest "$HOME" = /tmp\ntest -z "${PAPERKITE_ROOT:-}"\nprintf "Controlled" > generated.tex\npdflatex -no-shell-escape -halt-on-error -interaction=batchmode "$1"',
        );
        const original = {
          format: "zip" as const,
          data: yield* Effect.promise(() => zip.generateAsync({ type: "base64" })),
        };
        const partial = yield* Effect.promise(() => readSource(original, null, { partial: true }));
        expect(partial.missing).toEqual(["generated.tex"]);
        expect(partial.segments).toEqual(["Hello"]);
        const source = yield* Effect.promise(() => readSource(original, null, { script: true }));
        const bytes = yield* Effect.promise(() => source.populate([], []));
        const rendered = yield* renderPdf(image, "zip", bytes, {
          engine: "script",
          release: "2025",
          packages: [],
        });
        expect(yield* extract(image, rendered)).toContain("Hello Controlled");
      }).pipe(Effect.provide(NodeServices.layer)),
  );
}
