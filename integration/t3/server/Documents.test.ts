import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import type { Mapping } from "@paperkite/contracts/documents";
import { checkMappings, defaultFields, suggestions } from "@paperkite/core/Documents";
import { createDocuments } from "@paperkite/core/DocumentStore";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import JSZip from "jszip";
import { createApplications, saveApplication } from "./Applications.ts";
import { readSource } from "./DocumentSource.ts";
import * as Documents from "./Documents.ts";

const tex = (body: string) => ({
  format: "tex" as const,
  data: Buffer.from(
    "\\documentclass{article}\n\\begin{document}\n" + body + "\n\\end{document}",
  ).toString("base64"),
});
const mapping: Mapping = { index: 0, label: "Name", source: "name", match: "Mara Beispiel" };
const name = { key: "name", label: "Name", entries: ["Mara Beispiel"] };

it("accepts only unambiguous exact spans and quotes input independently of the TeX template", async () => {
  const source = await readSource(
    tex("\\textbf{Mara Beispiel} % omit this comment\n{{Firma}}\n\\input{missing}"),
  );
  expect(source.segments).toEqual(["Mara Beispiel", "{{Firma}}"]);
  expect(checkMappings(source.segments, [mapping, { ...mapping, match: "Mara" }])).toBe(false);
  expect(checkMappings(["Mara Beispiel, Mara Beispiel"], [mapping])).toBe(false);
  expect(checkMappings(source.segments, [{ ...mapping, index: 90 }])).toBe(false);
  const fields = [
    { ...name, entries: ["A & B_50% \\input{x}"] },
    { key: "company", label: "Firma", entries: ["Ziel GmbH"] },
  ];
  const result = await source.populate([mapping, ...suggestions(source.segments)], fields);
  const output = new TextDecoder().decode(result);
  expect(output).toContain("\\textbf{A \\& B\\_50\\% \\textbackslash{}input\\{x\\}}");
  expect(output).toContain("Ziel GmbH");
  expect(output).not.toContain("{{Firma}}");
});

async function word(body: string, extra?: string) {
  const archive = new JSZip();
  archive.file(
    "[Content_Types].xml",
    '<Types><Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  archive.file(
    "word/document.xml",
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      body +
      "</w:body></w:document>",
  );
  if (extra) archive.file(extra, "active");
  return { format: "docx" as const, data: await archive.generateAsync({ type: "base64" }) };
}

it("replaces a value across Word runs without changing neighboring text, formatting or the original", async () => {
  const doc = await word(
    "<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Von Mara Bei</w:t></w:r><w:r><w:t>spiel, Berlin</w:t></w:r></w:p>",
  );
  const source = await readSource(doc);
  expect(source.segments).toEqual(["Von Mara Beispiel, Berlin"]);
  const output = await source.populate([mapping], [{ ...name, entries: ["A & <B>"] }]);
  const zip = await JSZip.loadAsync(output);
  const xml = await zip.file("word/document.xml")!.async("string");
  expect(xml).toContain("<w:b/>");
  expect(xml).toContain("Von A &amp; &lt;B&gt;");
  expect(xml).toContain(", Berlin");
  expect((await readSource(doc)).segments).toEqual(source.segments);
});

it("rejects active, invalid and oversized inputs before rendering", async () => {
  const body = "<w:p><w:r><w:t>Name</w:t></w:r></w:p>";
  for (const file of [
    "word/vbaProject.bin",
    "word/activeX/part.xml",
    "word/embeddings/data.xml",
    "../document.xml",
  ]) {
    await expect(readSource(await word(body, file))).rejects.toThrow();
  }
  await expect(readSource(await word("<!DOCTYPE x>" + body))).rejects.toThrow();
  await expect(readSource(tex("x".repeat(300001)))).rejects.toThrow();
  await expect(readSource({ format: "docx", data: "invalid" })).rejects.toThrow();
});

it("preserves order and hides individual experience entries when filling a separate copy", async () => {
  const source = await readSource(tex("Entry A\nEntry B"));
  const mappings = source.segments.map((match, index) => ({
    index,
    match,
    label: "Jobs",
    source: "experience" as const,
  }));
  const fields = defaultFields(mappings);
  expect(fields[0]?.entries).toEqual(["Entry A", "Entry B"]);
  const result = await source.populate(mappings, [
    { ...fields[0]!, entries: ["A", "excluded", "B", "C"], hidden: [1] },
  ]);
  expect(new TextDecoder().decode(result)).toContain("A\nB\\newline{}C");
});

it.effect(
  "imports atomically, rejects stale saves and isolates profile and application revisions",
  () =>
    Effect.gen(function* () {
      yield* createApplications;
      yield* createDocuments;
      const service = yield* Documents.Documents;
      const id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
      const second = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
      const template = {
        id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
        format: "tex",
        kind: "cv",
        name: "Basis",
      } as const;
      for (const applicationId of [id, second]) {
        yield* saveApplication({
          id: applicationId,
          revision: 0,
          company: applicationId === id ? "A" : "B",
          position: "Role",
          contact: "",
          deadline: "",
          status: "draft",
          notes: "",
          posting: "",
        });
      }
      const original = tex("Mara Beispiel\n{{Firma}}");
      const profile = { revision: 0, fields: [name] };
      const mappings = [mapping, ...suggestions(["Mara Beispiel", "{{Firma}}"])];
      const request = { action: "import", original, template, profile, mappings } as const;
      expect(yield* service.execute(request)).toEqual({ type: "saved" });
      expect(yield* service.execute({ ...request, template: { ...template, id: second } })).toEqual(
        { type: "error", reason: "conflict" },
      );
      const target = { applicationId: id, kind: "cv" } as const;
      const open = { action: "open", templateId: template.id, ...target } as const;
      const result = yield* service.execute(open);
      if (result.type !== "fields") throw new Error("Missing fields");
      expect(result.fields.map((f) => f.entries[0])).toEqual(["Mara Beispiel", "A"]);
      const save = {
        action: "save",
        ...target,
        document: { templateId: template.id, revision: 0, fields: result.fields },
      } as const;
      expect(yield* service.execute(save)).toEqual({ type: "saved" });
      expect(yield* service.execute(save)).toEqual({ type: "error", reason: "conflict" });
      expect(yield* service.execute({ ...save, kind: "cover" })).toEqual({
        type: "error",
        reason: "invalid",
      });
      expect(
        yield* service.execute({
          action: "profile",
          profile: { revision: 1, fields: [{ ...name, entries: ["Other"] }] },
        }),
      ).toEqual({ type: "saved" });
      const next = yield* service.execute({ ...open, applicationId: second });
      if (next.type !== "fields") throw new Error("Missing fields");
      expect(next.fields.map((f) => f.entries[0])).toEqual(["Other", "B"]);
      const library = yield* service.execute({ action: "library", ...target });
      if (library.type !== "library") throw new Error("Missing library");
      expect(library.library.templates).toEqual([template]);
      expect(library.library.document?.fields).toEqual(result.fields);
      expect(yield* service.execute({ action: "pdf", ...target, revision: 2 })).toEqual({
        type: "error",
        reason: "conflict",
      });
      expect(
        yield* service.execute({ action: "analyze", kind: "cv", segments: ["Mara Beispiel"] }),
      ).toEqual({ type: "error", reason: "agent" });
    }).pipe(
      Effect.provide(
        Documents.layer.pipe(
          Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })),
          Layer.provide(NodeServices.layer),
        ),
      ),
    ),
);

it.effect(
  "applicant background stays attached to its entry and out of document and renderer inputs",
  () =>
    Effect.gen(function* () {
      yield* createApplications;
      yield* createDocuments;
      const service = yield* Documents.Documents;
      const applicationId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
      yield* saveApplication({
        id: applicationId,
        revision: 0,
        company: "Dawn",
        position: "Designer",
        status: "draft",
        deadline: "",
        posting: "",
        contact: "",
        notes: "",
      });
      const rows = [
        { id: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa", text: "Design", note: "März\nTeam 5" },
        { id: "bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb", text: "Design", note: "Team 8" },
      ] as const;
      const profile = {
        revision: 0,
        fields: [{ key: "experience", label: "Roles", entries: rows }],
      };
      const template = { id: applicationId, format: "tex", kind: "cv", name: "A" } as const;
      const original = tex("{{Berufserfahrung}}");
      const mappings = suggestions(["{{Berufserfahrung}}"]);
      expect(
        yield* service.execute({ action: "import", profile, template, original, mappings }),
      ).toEqual({ type: "saved" });
      const source = yield* Effect.promise(() => readSource(original));
      const target = { applicationId, kind: "cv" } as const;
      const open = { action: "open", ...target, templateId: template.id } as const;
      const first = yield* service.execute(open);
      const plain = [
        { key: "experience", label: "Berufserfahrung", entries: ["Design", "Design"] },
      ];
      expect(first).toEqual({ type: "fields", fields: plain });
      const rendered = yield* Effect.promise(() => source.populate(mappings, plain));
      const changed = [
        { ...rows[1], note: "Team 9" },
        { ...rows[0], note: "" },
      ];
      expect(
        yield* service.execute({
          action: "profile",
          profile: { revision: 1, fields: [{ ...profile.fields[0]!, entries: changed }] },
        }),
      ).toEqual({ type: "saved" });
      const library = yield* service.execute({ action: "library", ...target });
      if (library.type !== "library") throw new Error("Missing profile");
      expect(library.library.profile.fields[0]?.entries).toEqual(changed);
      const after = yield* service.execute(open);
      expect(after).toEqual(first);
      if (after.type !== "fields") throw new Error("Missing CV");
      expect(yield* Effect.promise(() => source.populate(mappings, after.fields))).toEqual(
        rendered,
      );
      expect(
        yield* service.execute({
          action: "profile",
          profile: {
            revision: 2,
            fields: [{ ...profile.fields[0]!, entries: [rows[0], rows[0]] }],
          },
        }),
      ).toEqual({ type: "error", reason: "invalid" });
    }).pipe(
      Effect.provide(
        Documents.layer.pipe(
          Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })),
          Layer.provide(NodeServices.layer),
        ),
      ),
    ),
);
