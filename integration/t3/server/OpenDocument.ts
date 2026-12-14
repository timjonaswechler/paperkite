import { SaxesParser, type SaxesTagNS } from "saxes";

export const odtMime = "application/vnd.oasis.opendocument.text";
const ns = "urn:oasis:names:tc:opendocument:xmlns:";
const textNs = ns + "text:1.0";
const officeNs = ns + "office:1.0";
const manifestNs = ns + "manifest:1.0";
const styleNs = ns + "style:1.0";
const picture = /^(?:Pictures|Thumbnails)\/[^/]+\.(?:png|jpe?g|gif|bmp|tiff?|webp)$/i;

export const emptyAccelerator = "Configurations2/accelerator/current.xml";

export function isOdtPart(name: string) {
  return (
    name === emptyAccelerator ||
    name === "mimetype" ||
    name === "META-INF/manifest.xml" ||
    name === "manifest.rdf" ||
    /^(?:content|styles|settings|meta)\.xml$/.test(name) ||
    picture.test(name)
  );
}

function attribute(tag: SaxesTagNS, uri: string, local: string) {
  return Object.values(tag.attributes).find((a) => a.uri === uri && a.local === local)?.value;
}

function checkElement(tag: SaxesTagNS) {
  if (
    /^(?:script|event-listener|event-listeners|macro|object|object-ole|applet|plugin|floating-frame|form|binary-data|encryption-data|encrypted-key|section-source|table-source|dde-.*)$/i.test(
      tag.local,
    ) ||
    tag.uri === ns + "script:1.0" ||
    tag.uri === ns + "form:1.0"
  )
    throw new Error("Active or embedded ODT content");
  for (const attr of Object.values(tag.attributes)) {
    if (attr.uri === ns + "script:1.0" || attr.name === "xml:base")
      throw new Error("Unsafe ODT attribute");
    if (attr.local !== "href" || !attr.value) continue;
    if (tag.local === "a" && /^(?:https?:|mailto:|tel:|#)/i.test(attr.value)) continue;
    if (tag.local === "template" && !/[:/\\]/.test(attr.value)) continue;
    if (!picture.test(attr.value.replace(/^\.\//, ""))) throw new Error("Linked ODT resource");
  }
}

type Span = { start: number; end: number; text: string };

export function odtParagraphs(name: string, xml: string, images: Set<string>, fonts: Set<string>) {
  const parser = new SaxesParser({ xmlns: true });
  const paragraphs: Span[][] = [];
  const parents: SaxesTagNS[] = [];
  const families = new Map<string, string>();
  const blocks: Span[][] = [];
  let cursor = 0;
  let elements = 0;
  let skip = 0;
  let spaces = 0;
  let whitespace: Span | undefined;
  let hasText = false;
  let rootEntry = false;
  const isBlock = (tag: SaxesTagNS) =>
    tag.uri === textNs && (tag.local === "p" || tag.local === "h");

  parser.on("doctype", () => {
    throw new Error("DTD prohibited");
  });
  parser.on("processinginstruction", () => {
    throw new Error("Processing instruction prohibited");
  });
  parser.on("xmldecl", ({ encoding }) => {
    if (encoding && !/^utf-8$/i.test(encoding)) throw new Error("Expected UTF-8");
  });
  parser.on("opentag", (tag) => {
    if (parents.length >= 80 || ++elements > 100000) throw new Error("ODT markup budget");
    checkElement(tag);
    if (tag.local === "image") {
      const href = attribute(tag, "http://www.w3.org/1999/xlink", "href");
      if (href) images.add(href.replace(/^\.\//, ""));
    }
    if (tag.uri === styleNs && tag.local === "font-face") {
      const id = attribute(tag, styleNs, "name");
      const family = attribute(tag, ns + "svg-compatible:1.0", "font-family");
      if (id && family) families.set(id, family.replace(/^['"]|['"]$/g, ""));
    }
    if (name === "content.xml" && tag.uri === styleNs && tag.local === "text-properties") {
      const id = attribute(tag, styleNs, "font-name");
      if (id) fonts.add(families.get(id) ?? id);
    }
    const parent = parents.at(-1);
    if (!parent && name !== "manifest.rdf") {
      const manifest = name === "META-INF/manifest.xml";
      if (
        tag.uri !== (manifest ? manifestNs : officeNs) ||
        tag.local !== (manifest ? "manifest" : "document-" + name.slice(0, -4))
      )
        throw new Error("Incorrect ODT part");
    }
    if (name === "META-INF/manifest.xml" && tag.uri === manifestNs && tag.local === "file-entry") {
      const path = attribute(tag, manifestNs, "full-path");
      const media = attribute(tag, manifestNs, "media-type");
      if (path === "/") {
        if (rootEntry || media !== odtMime) throw new Error("Incorrect ODT type");
        rootEntry = true;
      } else if (
        !path ||
        (!isOdtPart(path) && !/^(?:Configurations2|Pictures|Thumbnails)\/$/.test(path)) ||
        /basic|script/i.test(media ?? "")
      ) {
        throw new Error("Unsupported ODT manifest entry");
      }
    }
    if (
      parents.length === 2 &&
      tag.uri === officeNs &&
      tag.local === "text" &&
      parent?.uri === officeNs &&
      parent.local === "body"
    )
      hasText = true;
    if (whitespace || parent?.local === "scripts") throw new Error("Unexpected ODT content");
    cursor = parser.position;
    parents.push(tag);
    if (
      skip ||
      tag.local === "annotation" ||
      tag.local === "tracked-changes" ||
      tag.local === "deletion"
    ) {
      skip++;
      return;
    }
    if (isBlock(tag)) {
      const runs: Span[] = [];
      blocks.push(runs);
      if (
        (name === "content.xml" &&
          hasText &&
          parents[2]?.uri === officeNs &&
          parents[2]?.local === "text") ||
        (name === "styles.xml" &&
          parents.some((p) => p.uri === styleNs && /^(?:header|footer)(?:-|$)/.test(p.local)))
      )
        paragraphs.push(runs);
    }
    if (!blocks.length || tag.uri !== textNs) return;
    if (tag.local === "s" || tag.local === "tab" || tag.local === "line-break") {
      const count = tag.local === "s" ? Number(attribute(tag, textNs, "c") ?? 1) : 1;
      if (!Number.isInteger(count) || count < 1 || count > 8000 || (spaces += count) > 80000)
        throw new Error("ODT whitespace budget");
      whitespace = {
        start: xml.lastIndexOf("<", cursor - 1),
        end: cursor,
        text: tag.local === "s" ? " ".repeat(count) : tag.local === "tab" ? "\t" : "\n",
      };
    }
  });
  const addText = (text: string, end: number) => {
    const parent = parents.at(-1);
    if ((whitespace || parent?.local === "scripts") && text.trim())
      throw new Error("Unexpected ODT text");
    if (
      !skip &&
      parent?.uri === textNs &&
      /^(?:p|h|span|a|ruby-base|placeholder)$/.test(parent.local)
    ) {
      blocks.at(-1)?.push({ start: cursor, end, text });
    }
  };
  // Saxes reports text after consuming the next '<'. Offsets refer to the raw XML, not decoded entities.
  parser.on("text", (text) => addText(text, parser.position - 1));
  parser.on("cdata", (text) => {
    addText(text, parser.position);
    cursor = parser.position;
  });
  parser.on("comment", () => {
    cursor = parser.position + 1;
  });
  parser.on("closetag", (tag) => {
    cursor = parser.position;
    parents.pop();
    if (skip) {
      skip--;
      return;
    }
    if (whitespace) {
      blocks.at(-1)!.push({ ...whitespace, end: cursor });
      whitespace = undefined;
    }
    if (isBlock(tag)) blocks.pop();
  });
  parser.write(xml).close();
  if ((name === "META-INF/manifest.xml" && !rootEntry) || (name === "content.xml" && !hasText))
    throw new Error("Not an ODT document");
  return paragraphs.filter((runs) => runs.some((run) => run.text.trim()));
}

export function odtWhitespace(escaped: string) {
  // Declare text locally so documents using a different prefix remain valid.
  const namespace = ' xmlns:text="' + textNs + '"';
  return escaped.replace(/\r\n?|\n|\t| +/g, (value, offset: number) => {
    if (value === "\t") return "<text:tab" + namespace + "/>";
    if (!value.startsWith(" ")) return "<text:line-break" + namespace + "/>";
    if (value.length === 1 && offset && offset + 1 < escaped.length) return " ";
    return "<text:s" + namespace + ' text:c="' + value.length + '"/>';
  });
}
