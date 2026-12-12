import type { Field, Mapping, Original } from "@paperkite/contracts/documents";
import { editsFor, type Edit } from "@paperkite/core/Documents";
import JSZip from "jszip";
import { SaxesParser } from "saxes";
import * as Yauzl from "yauzl";
import { isOdtPart, odtMime, odtParagraphs, odtWhitespace } from "./OpenDocument.ts";

type Span = { start: number; end: number; text: string };
const utf8 = new TextDecoder("utf-8", { fatal: true });
function splice(text: string, edits: Edit[]) {
  const parts: string[] = [];
  let offset = 0;
  for (const edit of edits.toSorted((a, b) => a.start - b.start)) {
    parts.push(text.slice(offset, edit.start), edit.value);
    offset = edit.end;
  }
  return parts.join("") + text.slice(offset);
}

function texLiteral(value: string) {
  const escape: Record<string, string> = {
    "\\": "\\textbackslash{}",
    "^": "\\textasciicircum{}",
    "~": "\\textasciitilde{}",
    "\n": "\\newline{}",
  };
  return value.replaceAll("\r", "").replace(/[\\{}$%#&_~^\n]/g, (c) => escape[c] ?? "\\" + c);
}

function tex(bytes: Uint8Array) {
  if (bytes.length > 300000) throw new Error("TeX size");
  const source = utf8.decode(bytes);
  const start = source.indexOf("\\begin{document}");
  const end = source.indexOf("\\end{document}", start);
  if (start < 0 || end < 0 || source.includes("\0"))
    throw new Error("Expected a complete TeX file");
  const spans: Span[] = [];
  // Only literal text can be mapped. Commands, comments and layout syntax never become model output.
  for (const token of source.matchAll(
    /%[^\r\n]*|\\(?:[a-zA-Z@]+\*?|.)|\{\{[\p{L} _-]+\}\}|[^\\%{}\r\n&$#~^_[\]]+/gu,
  )) {
    const text = token[0].trim();
    if (!text || text.startsWith("%") || text.startsWith("\\")) continue;
    const pos = token.index + token[0].indexOf(text);
    const prefix = source.slice(Math.max(0, pos - 60), pos);
    if (
      pos < start &&
      !/\\(?:name|firstname|familyname|address|phone|mobile|email|title|author|date|signature|recipient|social)(?:\[[^\]]*\])?\{(?:[^{}]*\}\{)*\s*$/i.test(
        prefix,
      )
    )
      continue;
    if (
      /\\(?:begin|end|label|ref|input|include|includegraphics|color|vspace|hspace|url|href)(?:\[[^\]]*\])?\{\s*$/.test(
        prefix,
      )
    )
      continue;
    if (pos > end) break;
    if (spans.length >= 500) throw new Error("Too many text passages");
    spans.push({ start: pos, end: pos + text.length, text });
  }
  const segments = spans.map((s) => s.text);
  return {
    segments,
    render: (edits: Map<number, Edit[]>) => {
      const changes: Edit[] = [];
      for (const [index, list] of edits) {
        const offset = spans[index]!.start;
        for (const edit of list)
          changes.push({
            start: offset + edit.start,
            end: offset + edit.end,
            value: texLiteral(edit.value),
          });
      }
      return Promise.resolve(new TextEncoder().encode(splice(source, changes)));
    },
  };
}

const wordNamespace = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
function wordParagraphs(xml: string) {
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
    if (tag.local === "p") {
      if (paragraph) throw new Error("Nested Word paragraph");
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

function replaceRuns(runs: Span[], edits: Edit[], odt: boolean) {
  const changes: Edit[] = [];
  let offset = 0;
  for (const run of runs) {
    const limit = offset + run.text.length;
    const local = edits
      .filter((e) => e.start < limit && e.end > offset)
      .map((e) => ({
        start: Math.max(0, e.start - offset),
        end: Math.min(run.text.length, e.end - offset),
        value: e.start >= offset ? e.value : "",
      }));
    if (local.length) {
      const escaped = splice(run.text, local)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
      const value = odt
        ? odtWhitespace(escaped)
        : escaped.replace(/\r?\n/g, '</w:t><w:br/><w:t xml:space="preserve">');
      changes.push({ start: run.start, end: run.end, value });
    }
    offset = limit;
  }
  return changes;
}

async function office(bytes: Buffer, format: "docx" | "odt") {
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
        if (odt || /^word\/(?:document|header\d+|footer\d+)\.xml$/.test(name)) {
          const start = paragraphs.length;
          const parsed = odt ? odtParagraphs(name, xml) : wordParagraphs(xml);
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
  return {
    segments,
    render: (edits: Map<number, Edit[]>) => {
      for (const story of stories) {
        const changes: Edit[] = [];
        for (const [index, list] of edits)
          if (index >= story.start && index < story.end)
            changes.push(...replaceRuns(paragraphs[index]!, list, odt));
        files.file(story.name, splice(story.xml, changes), { createFolders: false });
      }
      return files.generateAsync({ type: "uint8array" });
    },
  };
}

export async function readSource(original: Original) {
  const bytes = Buffer.from(original.data, "base64");
  if (bytes.length > 5242880 || bytes.toString("base64") !== original.data)
    throw new Error("Invalid input");
  const source = original.format === "tex" ? tex(bytes) : await office(bytes, original.format);
  const segments = source.segments;
  if (
    !segments.length ||
    segments.length > 500 ||
    segments.some((s) => s.length > 8000) ||
    segments.join("").length > 80000
  )
    throw new Error("Unsupported document length");
  return {
    segments,
    populate: (mappings: readonly Mapping[], fields: readonly Field[]) =>
      source.render(editsFor(segments, mappings, fields)),
  };
}
