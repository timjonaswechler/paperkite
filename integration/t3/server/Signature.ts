import { PNG } from "pngjs";
import type JSZip from "jszip";

// Only accept bounded, non-interlaced canvas exports. Check the allocation
// dimensions before decoding, including the absence of a second header.
export function decodeSignature(data: string) {
  const bytes = Buffer.from(data, "base64");
  if (
    bytes.length > 262144 ||
    bytes.length < 45 ||
    bytes.toString("base64") !== data ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString("latin1", 12, 16) !== "IHDR" ||
    bytes[24] !== 8 ||
    ![2, 6].includes(bytes[25]!) ||
    bytes[28] !== 0
  )
    throw new Error("Invalid signature");
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!width || !height || width > 720 || height > 240) throw new Error("Invalid size");
  let offset = 33;
  while (offset < bytes.length) {
    const type = bytes.toString("latin1", offset + 4, offset + 8);
    if (!["IDAT", "IEND", "sRGB", "gAMA", "cHRM", "pHYs"].includes(type))
      throw new Error("Unexpected image chunk");
    offset += 12 + bytes.readUInt32BE(offset);
    if (type === "IEND") break;
  }
  if (offset !== bytes.length) throw new Error("Invalid PNG");
  const pixels = PNG.sync.read(bytes).data;
  let ink = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3]! > 32 && Math.min(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) < 220) ink++;
  }
  if (ink < 12) throw new Error("Empty signature");
  const scale = Math.min(42 / width, 15 / height);
  return { bytes, width: width * scale, height: height * scale };
}

export type Signature = ReturnType<typeof decodeSignature>;

function append(xml: string, child: string) {
  const end = xml.lastIndexOf("</");
  if (end < 0) throw new Error("Missing root");
  return xml.slice(0, end) + child + xml.slice(end);
}

const relationships = "http://schemas.openxmlformats.org/package/2006/relationships";
const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const drawing = "http://schemas.openxmlformats.org/drawingml/2006/";
const odt = "urn:oasis:names:tc:opendocument:xmlns:";

export async function embedSignature(files: JSZip, story: string, image: Signature) {
  const isOdt = !story.startsWith("word/");
  const path = (isOdt ? "Pictures/" : "word/media/") + "paperkite-signature.png";
  if (!files.file(path)) {
    files.file(path, image.bytes, { createFolders: false });
    const name = isOdt ? "META-INF/manifest.xml" : "[Content_Types].xml";
    const xml = await files.file(name)!.async("string");
    files.file(
      name,
      append(
        xml,
        isOdt
          ? `<m:file-entry xmlns:m="${odt}manifest:1.0" m:full-path="${path}" m:media-type="image/png"/>`
          : `<Override xmlns="http://schemas.openxmlformats.org/package/2006/content-types" PartName="/${path}" ContentType="image/png"/>`,
      ),
      { createFolders: false },
    );
  }
  if (isOdt)
    return () =>
      `<draw:frame xmlns:draw="${odt}drawing:1.0" xmlns:text="${odt}text:1.0" xmlns:svg="${odt}svg-compatible:1.0" text:anchor-type="as-char" svg:width="${image.width.toFixed(3)}mm" svg:height="${image.height.toFixed(3)}mm"><draw:image xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="${path}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>`;

  const name = "word/_rels/" + story.slice(5) + ".rels";
  const xml =
    (await files.file(name)?.async("string")) ??
    `<Relationships xmlns="${relationships}"></Relationships>`;
  const used = new Set(xml.match(/paperkiteSignature[0-9]+/g));
  let suffix = 1;
  while (used.has("paperkiteSignature" + suffix)) suffix++;
  const id = "paperkiteSignature" + suffix;
  files.file(
    name,
    append(
      xml,
      `<Relationship xmlns="${relationships}" Id="${id}" Type="${office}/image" Target="media/paperkite-signature.png"/>`,
    ),
    { createFolders: false },
  );
  const extent = `cx="${Math.round(image.width * 36000)}" cy="${Math.round(image.height * 36000)}"`;
  return (index: number) =>
    `</w:t><w:drawing xmlns:wp="${drawing}wordprocessingDrawing" xmlns:a="${drawing}main" xmlns:pic="${drawing}picture" xmlns:r="${office}"><wp:inline><wp:extent ${extent}/><wp:docPr id="${1000000 + index}" name="Signature"/><a:graphic><a:graphicData uri="${drawing}picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="Signature"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${extent}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing><w:t xml:space="preserve">`;
}
