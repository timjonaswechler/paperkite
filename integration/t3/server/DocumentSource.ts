import type { Field, Mapping, Original } from "@paperkite/contracts/documents";
import { editsFor, type Edit } from "@paperkite/core/Documents";
import { decodeSignature, embedSignature, type Signature } from "./Signature.ts";
import { splice, tex } from "./TexSource.ts";
import { dependencies, ProjectQuestion } from "./TexDependencies.ts";
import { texProject } from "./TexProject.ts";
import JSZip from "jszip";
import { SaxesParser } from "saxes";
import * as Yauzl from "yauzl";
import {
  emptyAccelerator,
  isOdtPart,
  odtMime,
  odtParagraphs,
  odtWhitespace,
} from "./OpenDocument.ts";

type Span = { start: number; end: number; text: string };
const utf8 = new TextDecoder("utf-8", { fatal: true });

const wordNamespace = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
function wordParagraphs(xml: string, fonts: Set<string>, legacy: boolean) {
  const parser = new SaxesParser({ xmlns: true });
  const paragraphs: Span[][] = [];
  let paragraph: Span[] | undefined;
  let run: Span | undefined;
  let depth = 0;
  let count = 0;
  let deleted = 0;
  parser.on("doctype", () => {
    throw new Error("DTD prohibited");
  });
  parser.on("opentag", (tag) => {
    if (++depth > 80 || ++count > 100000) throw new Error("Word markup budget");
    if (tag.uri !== wordNamespace) return;
    if (tag.local === "del") deleted++;
    if (tag.local === "rFonts" && !deleted)
      for (const attr of Object.values(tag.attributes))
        if (attr.uri === wordNamespace && ["ascii", "hAnsi"].includes(attr.local))
          fonts.add(attr.value);
    if (tag.local === "p") {
      if (paragraph) throw new Error("Nested Word paragraph");
      paragraph = [];
    }
    if (!legacy && !deleted && paragraph?.length && ["br", "cr", "tab"].includes(tag.local)) {
      paragraphs.push(paragraph);
      paragraph = [];
    }
    if (tag.local === "t" && !tag.isSelfClosing && paragraph && !deleted)
      run = { start: parser.position, end: 0, text: "" };
  });
  parser.on("text", (text) => {
    if (run) run.text += text;
  });
  parser.on("closetag", (tag) => {
    depth--;
    if (tag.uri !== wordNamespace) return;
    if (tag.local === "del") deleted--;
    if (tag.local === "t" && run && paragraph) {
      run.end = xml.lastIndexOf("<", parser.position - 1);
      if (run.text) paragraph.push(run);
      run = undefined;
    }
    if (tag.local === "p" && paragraph) {
      if (paragraph.length) paragraphs.push(paragraph);
      paragraph = undefined;
    }
  });
  parser.write(xml).close();
  return paragraphs;
}

function wordImages(xml: string, images: Set<string>) {
  const parser = new SaxesParser({ xmlns: true });
  parser.on("opentag", (tag) => {
    if (tag.local !== "Relationship" || !tag.attributes.Type?.value.endsWith("/image")) return;
    const target = tag.attributes.Target?.value;
    if (!target || tag.attributes.TargetMode?.value === "External")
      throw new Error("Linked Word image");
    const part = decodeURIComponent(target);
    images.add(part.startsWith("/") ? part.slice(1) : "word/" + part.replace(/^\.\//, ""));
  });
  parser.write(xml).close();
}

function replaceRuns(runs: Span[], edits: Edit[], odt: boolean, draw: () => string) {
  const changes: Edit[] = [];
  let offset = 0;
  for (const run of runs) {
    const limit = offset + run.text.length;
    // NUL cannot occur in XML or field text. Insert the drawing after escaping all user text.
    const local = edits
      .filter((e) => e.start < limit && e.end > offset)
      .map((e) => ({
        start: Math.max(0, e.start - offset),
        end: Math.min(run.text.length, e.end - offset),
        value: e.start >= offset ? (e.signature ? "\0" : e.value) : "",
      }));
    if (local.length) {
      const escaped = splice(run.text, local)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
      const value = odt
        ? odtWhitespace(escaped)
        : escaped.replace(/\r?\n/g, '</w:t><w:br/><w:t xml:space="preserve">');
      changes.push({ start: run.start, end: run.end, value: value.replaceAll("\0", draw) });
    }
    offset = limit;
  }
  return changes;
}

async function office(bytes: Buffer, format: "docx" | "odt", partial: boolean, legacy: boolean) {
  const odt = format === "odt";
  const zip = await Yauzl.fromBufferPromise(bytes, {
    lazyEntries: true,
    strictFileNames: true,
    validateEntrySizes: true,
  });
  const files = new JSZip();
  // OpenDocument readers expect the first entry to be the uncompressed media type.
  if (odt) files.file("mimetype", odtMime, { compression: "STORE" });
  const names = new Set<string>();
  const images = new Set<string>();
  const fonts = new Set<string>();
  const paragraphs: Span[][] = [];
  const stories: { name: string; xml: string; start: number; end: number }[] = [];
  let total = 0;
  let documentType = false;
  try {
    if (zip.entryCount > 512) throw new Error("Too many parts");
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      if (name.endsWith("/")) continue;
      if (odt && !isOdtPart(name)) throw new Error("Unsupported ODT part");
      total += entry.uncompressedSize;
      if (
        total > 24 * 1024 * 1024 ||
        entry.uncompressedSize > 8 * 1024 * 1024 ||
        entry.isEncrypted() ||
        names.has(name.toLowerCase()) ||
        (!/^word\/printerSettings\/printerSettings[0-9]+\.bin$/.test(name) &&
          /(?:^|\/)(?:\.\.?|embeddings|activex|macros)(?:\/|$)|vba|\.(?:bin|exe|dll|js|vbs)$/i.test(
            name,
          ))
      )
        throw new Error("Unsupported archive");
      names.add(name.toLowerCase());
      const stream = await zip.openReadStreamPromise(entry);
      const buffers: Buffer[] = [];
      for await (const chunk of stream) buffers.push(chunk);
      const data = Buffer.concat(buffers);
      if (odt && name === emptyAccelerator) {
        if (data.length) throw new Error("Unsupported Writer shortcuts");
        files.file(name, data, { createFolders: false });
        continue;
      }
      if (odt && name === "mimetype") {
        documentType = data.equals(Buffer.from(odtMime));
        continue;
      }
      if ((odt && name === "manifest.rdf") || /\.(?:xml|rels)$/i.test(name)) {
        const xml = utf8.decode(data);
        if (
          /<!DOCTYPE|<!ENTITY|macroEnabled|vbaProject|oleObject|altChunk|DDEAUTO|INCLUDETEXT/i.test(
            xml,
          )
        )
          throw new Error("Active content");
        if (name === "[Content_Types].xml")
          documentType = xml.includes(
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
          );
        if (!odt && /^word\/_rels\/(?:document|header\d+|footer\d+)\.xml\.rels$/.test(name))
          wordImages(xml, images);
        if (odt || /^word\/(?:document|header\d+|footer\d+)\.xml$/.test(name)) {
          const start = paragraphs.length;
          const parsed = odt
            ? odtParagraphs(name, xml, images, fonts)
            : wordParagraphs(xml, fonts, legacy);
          for (const paragraph of parsed) paragraphs.push(paragraph);
          if (parsed.length) stories.push({ name, xml, start, end: paragraphs.length });
        }
      }
      files.file(name, data, { createFolders: false });
    }
  } finally {
    zip.close();
  }
  if (
    !documentType ||
    !files.file(odt ? "content.xml" : "word/document.xml") ||
    (odt && !files.file("META-INF/manifest.xml"))
  )
    throw new Error("Invalid office document");
  const segments = paragraphs.map((p) => p.map((run) => run.text).join(""));
  const missing = [...images].filter((path) => !files.file(path));
  if (missing.length && !partial)
    throw new ProjectQuestion({
      main: null,
      files: [],
      roots: [],
      missing: missing.slice(0, 64).map((path) => path.slice(0, 480)),
    });
  return {
    segments,
    missing: missing.slice(0, 64).map((path) => path.slice(0, 480)),
    fonts: [...fonts].filter((name) => name.trim() && name.length <= 120).slice(0, 64),
    render: async (edits: Map<number, Edit[]>, image?: Signature) => {
      const output = new JSZip();
      output.files = { ...files.files };
      let drawing = 0;
      if (
        image &&
        names.has(odt ? "pictures/paperkite-signature.png" : "word/media/paperkite-signature.png")
      )
        throw new Error("Signature file already exists");
      for (const story of stories) {
        const changes: Edit[] = [];
        let draw: ((index: number) => string) | undefined;
        for (const [index, list] of edits) {
          if (index < story.start || index >= story.end) continue;
          if (!draw && image && list.some((edit) => edit.signature))
            draw = await embedSignature(output, story.name, image);
          changes.push(...replaceRuns(paragraphs[index]!, list, odt, () => draw!(++drawing)));
        }
        output.file(story.name, splice(story.xml, changes), { createFolders: false });
      }
      return output.generateAsync({ type: "uint8array" });
    },
  };
}

export async function readSource(
  original: Original,
  selected?: string | null,
  { partial = false, legacy = false, script = false } = {},
) {
  const bytes = Buffer.from(original.data, "base64");
  if (bytes.length > 5242880 || bytes.toString("base64") !== original.data)
    throw new Error("Invalid input");
  let missing: string[] = [];
  const styles = new Set<string>();
  if (original.format === "tex" && selected !== undefined) {
    if (bytes.length > 300000) throw new Error("TeX size");
    missing = dependencies(
      "input.tex",
      new Map([["input.tex", utf8.decode(bytes)]]),
      new Set(),
      styles,
    );
    if (missing.length && !partial)
      throw new ProjectQuestion({ main: null, roots: [], files: [], missing });
  }
  const source: {
    main?: string;
    missing?: string[];
    xetex?: boolean;
    script?: string | undefined;
    roots?: string[];
    files?: string[];
    fonts?: string[];
    segments: string[];
    mappings?: readonly Mapping[] | undefined;
    render: (edits: Map<number, Edit[]>, image?: Signature) => Promise<Uint8Array>;
  } =
    original.format === "zip"
      ? await texProject(bytes, selected, { partial, script, styles })
      : original.format === "tex"
        ? tex(bytes)
        : await office(bytes, original.format, partial, legacy);
  const segments = source.segments;
  if (
    (!segments.length && !(partial && (source.missing?.length || missing.length))) ||
    segments.length > 500 ||
    segments.some((s) => s.length > 8000) ||
    segments.join("").length > 80000
  )
    throw new Error("Unsupported document length");
  return {
    segments,
    main: source.main ?? null,
    missing: source.missing ?? missing,
    styles,
    xetex: source.xetex ?? false,
    script: source.script,
    roots: source.roots ?? [],
    files: source.files ?? [],
    fonts: source.fonts ?? [],
    mappings: source.mappings,
    populate: async (mappings: readonly Mapping[], fields: readonly Field[]) => {
      const edits = editsFor(segments, mappings, fields);
      const signature = fields.find((f) => f.key === "signature");
      if (signature && !signature.signature) throw new Error("Missing signature");
      return source.render(
        edits,
        signature?.signature ? decodeSignature(signature.signature) : undefined,
      );
    },
  };
}
