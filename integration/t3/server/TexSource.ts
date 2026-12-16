import type { Edit } from "@paperkite/core/Documents";

import JSZip from "jszip";
import type { Signature } from "./Signature.ts";

export function texEdit(edit: Edit) {
  return edit.signature
    ? "\\includegraphics[width=42mm,height=15mm,keepaspectratio]{paperkite-signature.png}"
    : texLiteral(edit.value);
}

export function withGraphics(source: string) {
  return source.replace(/\\begin\{document\}/, "\\usepackage{graphicx}\n\\begin{document}");
}

type Span = { start: number; end: number; text: string };
export function splice(text: string, edits: Edit[]) {
  const parts: string[] = [];
  let offset = 0;
  for (const edit of edits.toSorted((a, b) => a.start - b.start)) {
    parts.push(text.slice(offset, edit.start), edit.value);
    offset = edit.end;
  }
  return parts.join("") + text.slice(offset);
}

export function texLiteral(value: string) {
  const escape: Record<string, string> = {
    "\\": "\\textbackslash{}",
    "^": "\\textasciicircum{}",
    "~": "\\textasciitilde{}",
    "\n": "\\newline{}",
  };
  return value.replaceAll("\r", "").replace(/[\\{}$%#&_~^\n]/g, (c) => escape[c] ?? "\\" + c);
}

export function texSpans(source: string, part: "main" | "body" | "header" = "main") {
  const start =
    part === "body" ? 0 : part === "header" ? source.length : source.indexOf("\\begin{document}");
  const end = part === "main" ? source.indexOf("\\end{document}", start) : source.length;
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
  return spans;
}

export function prefersXeTeX(text: string) {
  return /\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\{[^{}]*(?:fontspec|unicode-math|xeCJK)/.test(
    text.replace(/%[^\n\r]*/g, ""),
  );
}

export function tex(bytes: Uint8Array) {
  if (bytes.length > 300000) throw new Error("TeX size");
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const spans = texSpans(source);
  const segments = spans.map((s) => s.text);
  return {
    segments,
    xetex: prefersXeTeX(source),
    render: async (edits: Map<number, Edit[]>, image?: Signature) => {
      const changes: Edit[] = [];
      for (const [index, list] of edits) {
        const offset = spans[index]!.start;
        for (const edit of list)
          changes.push({
            start: offset + edit.start,
            end: offset + edit.end,
            value: texEdit(edit),
          });
      }
      const body = splice(source, changes);
      if (!image) return new TextEncoder().encode(body);
      const zip = new JSZip();
      zip.file("paperkite-main.tex", withGraphics(body));
      zip.file("paperkite-signature.png", image.bytes);
      return zip.generateAsync({ type: "uint8array" });
    },
  };
}
