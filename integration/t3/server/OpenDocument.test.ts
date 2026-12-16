import { expect, it } from "@effect/vitest";
import { DocumentRequest, type Mapping } from "@paperkite/contracts/documents";
import { defaultFields, suggestions } from "@paperkite/core/Documents";
import * as Schema from "effect/Schema";
import JSZip from "jszip";
import { readSource } from "./DocumentSource.ts";

const isDocumentRequest = Schema.is(DocumentRequest);
const mime = "application/vnd.oasis.opendocument.text";
const ns =
  'xmlns:o="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:t="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
const manifest =
  '<m:manifest xmlns:m="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">' +
  '<m:file-entry m:full-path="/" m:media-type="' +
  mime +
  '"/>' +
  '<m:file-entry m:full-path="content.xml" m:media-type="text/xml"/></m:manifest>';

async function odt(body: string, change?: (zip: JSZip) => void) {
  const zip = new JSZip();
  zip.file("mimetype", mime);
  zip.file("META-INF/manifest.xml", manifest);
  zip.file(
    "content.xml",
    "<o:document-content " +
      ns +
      "><o:scripts/><o:body><o:text>" +
      body +
      "</o:text></o:body></o:document-content>",
  );
  change?.(zip);
  return { format: "odt" as const, data: await zip.generateAsync({ type: "base64" }) };
}

it("accepts only the empty Writer keyboard configuration", async () => {
  const withShortcut = (value: string) =>
    odt("<t:p>Test</t:p>", (zip) => zip.file("Configurations2/accelerator/current.xml", value));
  expect((await readSource(await withShortcut(""))).segments).toEqual(["Test"]);
  await expect(readSource(await withShortcut("<config/>"))).rejects.toThrow(
    "Unsupported Writer shortcuts",
  );
});

it("edits ODT in place across styled spans and preserves unrelated parts and the original", async () => {
  const doc = await odt(
    '<t:h>CV</t:h><t:p>📝 &amp; <!--note--><t:span t:style-name="bold">Ma</t:span>ra<t:s/>Bei<t:span>spiel, Wien</t:span></t:p>' +
      "<o:annotation><t:p>Private comment</t:p></o:annotation><t:tracked-changes><t:p>Old name</t:p></t:tracked-changes>",
    (zip) => {
      zip.file("Pictures/logo.png", Uint8Array.of(1, 2, 3));
      zip.file(
        "styles.xml",
        "<o:document-styles " +
          ns +
          ' xmlns:s="urn:oasis:names:tc:opendocument:xmlns:style:1.0"><o:master-styles><s:master-page>' +
          "<s:header><t:p>Mara Beispiel</t:p></s:header><s:footer><t:p>Seite <t:page-number>1</t:page-number></t:p></s:footer>" +
          "</s:master-page></o:master-styles></o:document-styles>",
      );
    },
  );
  expect(isDocumentRequest({ action: "inspect", original: doc })).toBe(true);
  const source = await readSource(doc);
  expect(source.segments).toEqual(["CV", "📝 & Mara Beispiel, Wien", "Mara Beispiel", "Seite "]);
  const mappings: Mapping[] = [1, 2].map((index) => ({
    index,
    source: "name",
    label: "Name",
    match: "Mara Beispiel",
  }));
  const value = "Jörg  A&B <x>\nLinz\tAT";
  const bytes = await source.populate(mappings, [{ key: "name", label: "Name", entries: [value] }]);
  const zip = await JSZip.loadAsync(bytes);
  expect(Object.keys(zip.files)[0]).toBe("mimetype");
  expect(bytes[8]).toBe(0);
  expect(await zip.file("mimetype")!.async("string")).toBe(mime);
  expect(await zip.file("Pictures/logo.png")!.async("uint8array")).toEqual(Uint8Array.of(1, 2, 3));
  const content = await zip.file("content.xml")!.async("string");
  expect(content).toContain('<!--note--><t:span t:style-name="bold">Jörg');
  expect(content).toContain("A&amp;B &lt;x&gt;");
  expect(content).toContain("Private comment");
  const filled = await readSource({ format: "odt", data: Buffer.from(bytes).toString("base64") });
  expect(filled.segments).toEqual(["CV", "📝 & " + value + ", Wien", value, "Seite "]);
  const restored = await source.populate([], []);
  expect(
    (await readSource({ format: "odt", data: Buffer.from(restored).toString("base64") })).segments,
  ).toEqual(source.segments);
  expect((await readSource(doc)).segments).toEqual(source.segments);
});

it("fills placeholders and repeated entries inside ODT tables, lists and links", async () => {
  const doc = await odt(
    '<table:table xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"><table:table-row><table:table-cell>' +
      '<t:p><t:placeholder>{{Fir<t:span>ma}}</t:span></t:placeholder><t:tab/><t:a xmlns:x="http://www.w3.org/1999/xlink" x:href="mailto:cv@example.org">cv@example.org</t:a></t:p>' +
      "</table:table-cell></table:table-row></table:table>" +
      "<t:list><t:list-item><t:p><![CDATA[{{Berufserfahrung}}]]></t:p></t:list-item></t:list>",
  );
  const source = await readSource(doc);
  const mappings = suggestions(source.segments);
  expect(mappings.map((m) => m.source)).toEqual(["company", "email", "experience"]);
  const fields = defaultFields(mappings).map((f) =>
    f.key === "experience"
      ? { ...f, entries: ["A", "Private", "B"], hidden: [1] }
      : { ...f, entries: [f.key === "company" ? "Firma AG" : "info@example.org"] },
  );
  const data = Buffer.from(await source.populate(mappings, fields)).toString("base64");
  expect((await readSource({ format: "odt", data })).segments).toEqual([
    "Firma AG\tinfo@example.org",
    "A\nB",
  ]);
});

it("reports a missing ODT image and resolves the declared font family", async () => {
  const body =
    '<t:p>Text</t:p><s:font-face xmlns:s="urn:oasis:names:tc:opendocument:xmlns:style:1.0" s:name="Atlas1" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" svg:font-family="Atlas"/>' +
    '<s:text-properties xmlns:s="urn:oasis:names:tc:opendocument:xmlns:style:1.0" s:font-name="Atlas1"/>' +
    '<d:image xmlns:d="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:l="http://www.w3.org/1999/xlink" l:href="./Pictures/logo.png"/>';
  await expect(readSource(await odt(body))).rejects.toMatchObject({
    missing: ["Pictures/logo.png"],
  });
  const source = await readSource(
    await odt(body, (z) => z.file("Pictures/logo.png", Uint8Array.of(1, 2))),
  );
  expect(source.fonts).toEqual(["Atlas"]);
});

it("rejects ODT active content, external resources, invalid packages and unbounded text expansion", async () => {
  const p = "<t:p>Test</t:p>";
  for (const fragment of [
    "<o:scripts><o:script/></o:scripts>",
    '<s:event-listener xmlns:s="urn:oasis:names:tc:opendocument:xmlns:script:1.0"/>',
    '<d:object-ole xmlns:d="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"/>',
    '<d:image xmlns:d="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:l="http://www.w3.org/1999/xlink" l:href="https://example.org/i.png"/>',
    '<t:p><t:s t:c="2147483647"/></t:p>',
    '<t:p><t:s t:c="-1"/></t:p>',
    "<t:section>".repeat(90) + "</t:section>".repeat(90),
    "<t:p>bad",
  ])
    await expect(readSource(await odt(p + fragment))).rejects.toThrow();
  for (const change of [
    (z: JSZip) => z.file("Basic/Standard/Module1.xml", "bad"),
    (z: JSZip) => z.file("Scripts/python/mac.py", "bad"),
    (z: JSZip) => z.file("Object 1/content.xml", "bad"),
    (z: JSZip) =>
      z.file(
        "META-INF/manifest.xml",
        manifest.replace("/></m:manifest>", "><m:encryption-data/></m:file-entry></m:manifest>"),
      ),
    (z: JSZip) => z.file("meta.xml", "<!DOCTYPE x><x/>"),
    (z: JSZip) => z.file("mimetype", "application/vnd.oasis.opendocument.spreadsheet"),
    (z: JSZip) => z.remove("META-INF/manifest.xml"),
    (z: JSZip) => z.remove("content.xml"),
  ])
    await expect(readSource(await odt(p, change))).rejects.toThrow();
  await expect(readSource({ ...(await odt(p)), format: "docx" })).rejects.toThrow();
});
