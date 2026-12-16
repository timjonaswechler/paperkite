import type { Mapping } from "@paperkite/contracts/documents";
import type { Edit } from "@paperkite/core/Documents";
import * as NodeZlib from "node:zlib";
import JSZip from "jszip";
import * as Yauzl from "yauzl";
import { dependencies, ProjectQuestion } from "./TexDependencies.ts";
import { cvLayout } from "./TexCv.ts";
import type { Signature } from "./Signature.ts";
import { prefersXeTeX, splice, texEdit, texSpans, withGraphics } from "./TexSource.ts";

const decoder = new TextDecoder("utf-8", { fatal: true });
const encoder = new TextEncoder();
const layoutFile = /\.(?:tex|cls|sty|def)$/i;
const assetFile = /\.(?:png|jpe?g|pdf|otf|ttf)$/i;
const dataFile =
  /(?:^|\/)(?:profile\/(?:personal|education)|profiles\/general|lua\/formatter)\.lua$/;

// Read only regular files to memory. No paths or ZIP metadata from the upload are extracted on the host.
async function projectFiles(bytes: Buffer) {
  const zip = await Yauzl.fromBufferPromise(bytes, {
    lazyEntries: true,
    strictFileNames: true,
    validateEntrySizes: true,
  });
  const names = new Set<string>();
  const entries = new Map<string, Buffer>();
  let total = 0;
  let sourceSize = 0;
  try {
    if (zip.entryCount > 512) throw new Error("Too many project files");
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      const parts = name.replace(/\/$/, "").split("/");
      const directory = name.endsWith("/");
      const type = (entry.externalFileAttributes >>> 16) & 0xf000;
      const key = name.toLowerCase().replace(/\/$/, "");
      total += entry.uncompressedSize;
      if (
        name.length > 240 ||
        parts.length > 14 ||
        parts.some((p) => !p || p === "." || p === "..") ||
        /[\\:\u0000-\u001f]/.test(name) ||
        names.has(key) ||
        entry.isEncrypted() ||
        (type !== 0 && type !== (directory ? 0x4000 : 0x8000)) ||
        total > 24 * 1024 * 1024 ||
        entry.uncompressedSize > 8 * 1024 * 1024
      )
        throw new Error("Invalid project entry");
      names.add(key);
      if (
        directory ||
        parts.some((p) => p.startsWith(".") || /^(?:__MACOSX|build|archive|out)$/i.test(p))
      )
        continue;
      if (
        !layoutFile.test(name) &&
        !assetFile.test(name) &&
        !name.endsWith(".lua") &&
        parts.at(-1) !== "build.sh"
      )
        continue;
      if (
        parts.some(
          (part) => !/^[\p{L}\p{N}_][\p{L}\p{N}_ .-]*$/u.test(part) || /[ .]$/.test(part),
        ) ||
        /^paperkite-/i.test(parts.at(-1)!)
      )
        throw new Error("Unsupported project filename");
      if (!assetFile.test(name)) {
        sourceSize += entry.uncompressedSize;
        if (entry.uncompressedSize > 300000 || sourceSize > 1024 * 1024)
          throw new Error("Project source budget");
      }
      const stream = await zip.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      let length = 0;
      for await (const chunk of stream) {
        length += chunk.length;
        if (length > entry.uncompressedSize) throw new Error("Incorrect entry size");
        chunks.push(chunk);
      }
      const content = Buffer.concat(chunks);
      if (length !== entry.uncompressedSize || NodeZlib.crc32(content) !== entry.crc32)
        throw new Error("Corrupt project entry");
      entries.set(name, content);
    }
  } finally {
    zip.close();
  }
  const paths = Array.from(entries.keys());
  const base = paths[0]?.split("/")[0] + "/";
  const prefix = paths.every((p) => p.startsWith(base)) ? base.length : 0;
  const files = new Map<string, Uint8Array>();
  for (const [path, content] of entries) {
    const name = path.slice(prefix);
    if (!name.endsWith(".lua") || dataFile.test(name)) files.set(name, content);
  }
  return files;
}

type Layout = {
  segments: string[];
  mappings?: Mapping[];
  render: (edits: Map<number, Edit[]>) => Map<string, string>;
};

function projectLayout(main: string, sources: ReadonlyMap<string, string>): Layout {
  const spans: { path: string; start: number; text: string }[] = [];
  const visited = new Set<string>();
  const active = new Set<string>();
  function visit(path: string, part: "main" | "header" | "body") {
    if (active.has(path)) throw new Error("Circular include");
    if (visited.has(path)) return;
    if (active.size >= 24) throw new Error("Too many nested inputs");
    visited.add(path);
    active.add(path);
    const source = sources.get(path)!;
    const start = source.indexOf("\\begin{document}");
    const end = source.indexOf("\\end{document}", start);
    const positions = texSpans(source, part);
    let offset = 0;
    for (const input of source.matchAll(/%[^\n\r]*|\\(?:input|include)\s*\{([^{}%\n\r]+)\}/g)) {
      if (!input[1] || (part === "main" && input.index > end)) continue;
      const relative = input[1].trim().replace(/^\.\//, "");
      const file = relative.endsWith(".tex") ? relative : relative + ".tex";
      if (!sources.has(file)) continue; // Missing inputs were collected during dependency resolution.
      while (offset < positions.length && positions[offset]!.start < input.index)
        spans.push({ path, ...positions[offset++]! });
      while (offset < positions.length && positions[offset]!.start < input.index + input[0].length)
        offset++;
      visit(
        file,
        part === "header" || (part === "main" && input.index < start) ? "header" : "body",
      );
    }
    for (; offset < positions.length; offset++) spans.push({ path, ...positions[offset]! });
    active.delete(path);
  }
  visit(main, "main");
  return {
    segments: spans.map((s) => s.text),
    render(edits) {
      const patches = new Map<string, Edit[]>();
      for (const [index, list] of edits) {
        const { path, start } = spans[index]!;
        const changes = patches.get(path) ?? [];
        for (const edit of list)
          changes.push({
            start: start + edit.start,
            end: start + edit.end,
            value: texEdit(edit),
          });
        patches.set(path, changes);
      }
      const result = new Map(sources);
      for (const [path, changes] of patches) result.set(path, splice(sources.get(path)!, changes));
      return result;
    },
  };
}

export async function texProject(
  bytes: Buffer,
  selected: string | null | undefined,
  { partial, script, styles }: { partial: boolean; script: boolean; styles: Set<string> },
) {
  const files = await projectFiles(bytes);
  const read = (name: string) => {
    const data = files.get(name);
    if (!data) throw new Error("Missing project file");
    const text = decoder.decode(data);
    if (text.includes("\0")) throw new Error("Expected UTF-8 text");
    return text;
  };
  const sources = new Map<string, string>();
  for (const name of files.keys()) if (layoutFile.test(name)) sources.set(name, read(name));
  const roots = Array.from(sources)
    .filter(([name, text]) => {
      if (!/\.tex$/i.test(name)) return false;
      const body = text.replace(/%[^\n\r]*/g, "");
      return body.includes("\\begin{document}") && body.includes("\\end{document}");
    })
    .map(([name]) => name);
  const paths = Array.from(files.keys());
  if (!roots.length || (selected != null && !roots.includes(selected)))
    throw new Error("Invalid main TeX document");
  // Only previously approved templates without a stored root use the original main.tex convention.
  const choice =
    selected ??
    (roots.length === 1
      ? roots[0]
      : selected === undefined
        ? roots.find((name) => name === "main.tex")
        : undefined);
  if (!choice) throw new ProjectQuestion({ main: null, roots, files: paths, missing: [] });
  const folder = choice.slice(0, choice.lastIndexOf("/") + 1);
  if (folder) {
    const entries = Array.from(files);
    files.clear();
    for (const [path, data] of entries) {
      if (path.startsWith(folder)) files.set(path.slice(folder.length), data);
    }
    sources.clear();
    for (const name of files.keys()) if (layoutFile.test(name)) sources.set(name, read(name));
  }
  const main = choice.slice(folder.length);
  const source = sources.get(main)!;
  const missing = dependencies(main, sources, new Set(files.keys()), styles);
  const custom = source.includes("\\begin{luacode}");
  if (custom)
    for (const file of ["profile/personal.lua", "profile/education.lua", "profiles/general.lua"])
      if (!files.has(file)) missing.push(file);
  const question = (names: string[]) =>
    new ProjectQuestion({
      main: choice,
      roots,
      files: paths,
      missing: names.map((name) => folder + name),
    });
  // A confirmed script may generate a referenced file before running TeX.
  if (missing.length && ((!partial && !script) || custom)) throw question(missing);
  const scriptText = files.has("build.sh") ? read("build.sh") : undefined;
  if (
    scriptText !== undefined &&
    (scriptText.length > 16384 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(scriptText))
  )
    throw new Error("Unsupported build script");
  if (script && !scriptText?.trim()) throw new Error("Missing build script");
  const cv = custom ? cvLayout(source, files, read, question) : undefined;
  const layout: Layout = cv
    ? {
        segments: cv.segments,
        mappings: cv.mappings,
        render(edits) {
          const result = new Map(sources);
          result.set(main, cv.render(edits));
          const fonts = result.get("preamble/fonts.tex");
          // XeTeX resolves these Source Sans 3 faces by their PostScript names.
          if (fonts?.includes("{SourceSans3}"))
            result.set(
              "preamble/fonts.tex",
              fonts.replaceAll("*-LightItalic", "*-LightIt").replaceAll("*-Italic", "*-It"),
            );
          return result;
        },
      }
    : projectLayout(main, sources);
  const xetex = !!cv || Array.from(sources.values()).some(prefersXeTeX);
  return {
    main: choice,
    roots,
    files: paths,
    missing: missing.map((name) => folder + name),
    script: scriptText,
    xetex,
    segments: layout.segments,
    mappings: layout.mappings,
    render(edits: Map<number, Edit[]>, image?: Signature) {
      const archive = new JSZip();
      if (script && scriptText) {
        archive.file("build.sh", scriptText);
        archive.file("paperkite-entry", main);
      }
      if (image) archive.file("paperkite-signature.png", image.bytes);
      for (const [name, text] of layout.render(edits)) {
        const path =
          name === main && !script ? (xetex ? "paperkite-xe.tex" : "paperkite-main.tex") : name;
        archive.file(path, encoder.encode(name === main && image ? withGraphics(text) : text), {
          createFolders: false,
        });
      }
      for (const [name, bytes] of files)
        if (assetFile.test(name)) archive.file(name, bytes, { createFolders: false });
      return archive.generateAsync({ type: "uint8array", compression: "STORE" });
    },
  };
}
