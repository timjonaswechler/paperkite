import { previewImportPrompt } from "@paperkite/core/ApplicationPrompts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it, vi } from "@effect/vitest";
import type { Mapping, Original } from "@paperkite/contracts/documents";
import {
  checkMappings,
  defaultFields,
  suggestions,
  populate,
  relocateMappings,
  validProfile,
} from "@paperkite/core/Documents";
import {
  addDocumentBuilds,
  createDocumentPreferences,
  createDocuments,
  createImports,
  createTemplateVersions,
  makeStore,
} from "@paperkite/core/DocumentStore";
import * as TextGenerationOperations from "@t3tools/provider-core/server/textGenerationOperations";
import * as ProviderInstallationGate from "../../provider/ProviderInstallationGate.ts";
import * as ProviderInstanceRegistry from "../../provider/ProviderInstanceRegistry.ts";
import * as TextGenerators from "../../textGeneration/TextGenerators.ts";
import * as DocumentAnalysis from "./DocumentAnalysis.ts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import JSZip from "jszip";
import { PNG } from "pngjs";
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

it.effect("uses the chosen text generator for both kinds and rejects invented spans", () => {
  const selection = {
    instanceId: "fixture",
    model: "analysis",
    options: [{ id: "reasoningEffort", value: "high" }],
  };
  const prompts: string[] = [];
  const runner: TextGenerationOperations.Runner = (request) => {
    expect(request.operation).toBe("analyzeDocument");
    expect(request.modelSelection).toEqual(selection);
    prompts.push(request.prompt);
    return TextGenerationOperations.decodeJsonReply(
      request,
      "fixture",
      JSON.stringify({ mappings: [mapping] }),
    );
  };
  return Effect.gen(function* () {
    for (const kind of ["cv", "cover"] as const) {
      const request = {
        action: "analyze",
        kind,
        segments: [mapping.match],
        settingsRevision: 1,
      } as const;
      expect(yield* DocumentAnalysis.analyzeDocument(request, selection)).toEqual([mapping]);
      const preview = previewImportPrompt(kind, true);
      expect(preview).not.toContain(mapping.match);
      expect(preview.replace("{{paragraph}}", mapping.match)).toBe(prompts.at(-1));
      expect(preview).toContain(previewImportPrompt(kind, false));
      expect(prompts.at(-1)).toContain(kind === "cv" ? "a CV" : "a cover letter");
      expect(
        yield* Effect.flip(
          DocumentAnalysis.analyzeDocument({ ...request, segments: ["Other name"] }, selection),
        ),
      ).toBe("agent");
    }
    expect(prompts).toHaveLength(4);
  }).pipe(
    Effect.provide(
      DocumentAnalysis.layer.pipe(
        Layer.provide([
          Layer.mock(TextGenerators.TextGenerators)({
            runner: (id) => Effect.succeed(id === selection.instanceId ? runner : undefined),
          }),
          Layer.mock(ProviderInstallationGate.ProviderInstallationGate)({}),
          Layer.mock(ProviderInstanceRegistry.ProviderInstanceRegistry)({}),
        ]),
        Layer.provideMerge(NodeServices.layer),
      ),
    ),
  );
});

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

it("reports explicit Word fonts and missing image relationships before PDF approval", async () => {
  const doc = await word(
    '<w:p><w:r><w:rPr><w:rFonts w:ascii="Atlas" w:hAnsi="Atlas"/></w:rPr><w:t>Alex</w:t></w:r></w:p>',
  );
  expect((await readSource(doc)).fonts).toEqual(["Atlas"]);
  const archive = await JSZip.loadAsync(doc.data, { base64: true });
  archive.file(
    "word/_rels/document.xml.rels",
    '<Relationships><Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/avatar.png"/></Relationships>',
  );
  const original = { ...doc, data: await archive.generateAsync({ type: "base64" }) };
  await expect(readSource(original)).rejects.toMatchObject({ missing: ["word/media/avatar.png"] });
});

it("does not turn profile placeholders into personal information on the first import", () => {
  const fields = defaultFields(
    suggestions([
      "{{Name}}",
      "{{Berufserfahrung}}",
      "{{Berufserfahrung}}",
      "me@example.org",
      "{{Firma}}",
    ]),
  );
  expect(fields.map(({ key, entries }) => [key, entries])).toEqual([
    ["name", [""]],
    ["experience", ["", ""]],
    ["email", ["me@example.org"]],
    ["company", ["{{Firma}}"]],
  ]);
  expect(defaultFields([mapping])).toEqual([name]);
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
      yield* createImports;
      yield* createTemplateVersions;
      yield* addDocumentBuilds;
      yield* createDocumentPreferences;
      const service = yield* Documents.Documents;
      const id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
      const second = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
      const template = {
        id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
        format: "tex",
        kind: "cv",
        name: "Basis",
        version: 1,
        baseId: null,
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
      const begin = {
        action: "beginImport",
        original,
        kind: template.kind,
        name: template.name,
        id: template.id,
      } as const;
      const draft = { name: template.name, mappings, profile, reviewing: true };
      const ticket = { id: template.id, revision: 1 };
      const conflict = { type: "error", reason: "conflict" };
      expect(yield* service.execute(begin)).toMatchObject({ type: "session", ...ticket });
      expect(yield* service.execute({ action: "approveImport", ...ticket })).toEqual(conflict);
      expect(yield* service.execute({ action: "checkImport", ...ticket })).toEqual({
        type: "error",
        reason: "invalid",
      });
      expect(yield* service.execute({ action: "editImport", ...ticket, draft })).toEqual({
        type: "saved",
      });
      expect(yield* service.execute({ action: "editImport", ...ticket, draft })).toEqual(conflict);
      ticket.revision++;
      expect(yield* service.execute({ action: "checkImport", ...ticket })).toEqual({
        type: "pdf",
        data: "proof",
      });
      ticket.revision++;
      expect(yield* service.execute({ action: "resumeImport", id: ticket.id })).toMatchObject({
        type: "session",
        draft,
        proof: "proof",
      });
      expect(yield* service.execute({ action: "editImport", ...ticket, draft })).toEqual({
        type: "saved",
      });
      ticket.revision++;
      expect(yield* service.execute({ action: "approveImport", ...ticket })).toEqual(conflict);
      expect(yield* service.execute({ action: "checkImport", ...ticket })).toEqual({
        type: "pdf",
        data: "proof",
      });
      ticket.revision++;
      yield* service.execute({ ...begin, id: second });
      yield* service.execute({ action: "editImport", id: second, revision: 1, draft });
      yield* service.execute({ action: "checkImport", id: second, revision: 2 });
      expect(yield* service.execute({ action: "approveImport", ...ticket })).toEqual({
        type: "approved",
        template,
      });
      expect(yield* service.execute({ action: "approveImport", ...ticket })).toEqual(conflict);
      expect(yield* service.execute({ action: "approveImport", id: second, revision: 3 })).toEqual(
        conflict,
      );
      expect(yield* service.execute({ action: "imports", kind: "cv" })).toMatchObject({
        type: "imports",
        items: [
          {
            id: second,
            revision: 3,
            name: "Basis",
            bytes: Buffer.from(original.data, "base64").length,
          },
        ],
        templates: [{ ...template, bytes: Buffer.from(original.data, "base64").length }],
      });
      expect(yield* service.execute({ action: "discardImport", id: second, revision: 3 })).toEqual({
        type: "saved",
      });
      const pin = {
        action: "selectTemplate",
        kind: "cv",
        previous: null,
        id: template.id,
      } as const;
      expect(yield* service.execute({ ...pin, kind: "cover" })).toEqual(conflict);
      expect(yield* service.execute(pin)).toEqual({ type: "saved" });
      expect(yield* service.execute(pin)).toEqual(conflict);
      expect(yield* service.execute({ action: "imports", kind: "cv" })).toMatchObject({
        selectedId: template.id,
      });
      const freshId = "dddddddd-dddd-dddd-dddd-dddddddddddd";
      const fresh = {
        id: freshId,
        revision: 0,
        company: "New",
        position: "Role",
        contact: "",
        deadline: "",
        status: "draft",
        notes: "",
        posting: "",
      } as const;
      const overrideId = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee";
      const override = { ...fresh, id: overrideId };
      expect(
        yield* saveApplication({ ...override, templates: { cv: null, cover: template.id } }),
      ).toBe("templates");
      expect(yield* saveApplication({ ...override, templates: { cv: second, cover: null } })).toBe(
        "templates",
      );
      expect(
        yield* saveApplication({ ...override, templates: { cv: null, cover: null } }),
      ).toMatchObject({ id: overrideId });
      const optedOut = yield* service.execute({
        action: "library",
        kind: "cv",
        applicationId: overrideId,
      });
      if (optedOut.type !== "library") throw new Error("Missing application without templates");
      expect(optedOut.library.initialDraft).toBeUndefined();
      yield* saveApplication(fresh);
      expect(yield* service.execute({ ...pin, id: null, previous: template.id })).toEqual({
        type: "saved",
      });
      const chosenId = "ffffffff-ffff-ffff-ffff-ffffffffffff";
      expect(
        yield* saveApplication({
          ...fresh,
          id: chosenId,
          templates: { cv: template.id, cover: null },
        }),
      ).toMatchObject({ id: chosenId });
      expect(
        yield* saveApplication({ ...fresh, id: chosenId, templates: { cv: null, cover: null } }),
      ).toBe("conflict");
      expect(
        yield* saveApplication({
          ...fresh,
          id: chosenId,
          revision: 1,
          templates: { cv: null, cover: null },
        }),
      ).toBe("conflict");
      expect(
        yield* service.execute({ action: "library", kind: "cv", applicationId: chosenId }),
      ).toMatchObject({ library: { initialDraft: { templateId: template.id } } });
      yield* saveApplication({ ...fresh, revision: 1, company: "Updated" });
      const pinned = yield* service.execute({
        action: "library",
        kind: "cv",
        applicationId: freshId,
      });
      if (pinned.type !== "library") throw new Error("Missing new application");
      expect(pinned.library.document).toBeNull();
      expect(pinned.library.initialDraft).toMatchObject({ templateId: template.id, revision: 0 });
      expect(pinned.library.initialDraft?.fields.map((f) => f.entries[0])).toEqual([
        "Mara Beispiel",
        "Updated",
      ]);
      const previous = yield* service.execute({ action: "library", kind: "cv", applicationId: id });
      if (previous.type !== "library") throw new Error("Missing earlier application");
      expect(previous.library.initialDraft).toBeUndefined();
      expect(
        yield* service.execute({
          action: "deleteTemplate",
          id: template.id,
          previous: template.name,
        }),
      ).toEqual({ type: "error", reason: "inUse" });
      const settings = {
        enabled: false,
        revision: 0,
        selection: {
          instanceId: "example",
          model: "fixture",
          options: [{ id: "reasoningEffort", value: "high" }],
        },
      };
      const nextSettings = { type: "settings", settings: { ...settings, revision: 1 } };
      expect(yield* service.execute({ action: "saveAnalysisSettings", settings })).toEqual(
        nextSettings,
      );
      expect(yield* service.execute({ action: "saveAnalysisSettings", settings })).toEqual(
        conflict,
      );
      expect(yield* service.execute({ action: "analysisSettings" })).toEqual(nextSettings);
      const store = yield* makeStore;
      expect(yield* store.original(ticket.id)).toMatchObject(original);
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
        yield* service.execute({
          action: "analyze",
          settingsRevision: 0,
          kind: "cv",
          segments: ["Mara Beispiel"],
        }),
      ).toEqual({ type: "error", reason: "agent" });
    }).pipe(
      Effect.provide(
        Documents.layerWithRenderer(() => Effect.succeed("proof")).pipe(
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
      yield* createImports;
      yield* createTemplateVersions;
      yield* addDocumentBuilds;
      yield* createDocumentPreferences;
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
      const template = {
        id: applicationId,
        format: "tex",
        kind: "cv",
        name: "A",
        version: 1,
        baseId: null,
      } as const;
      const original = tex("{{Berufserfahrung}}");
      const mappings = suggestions(["{{Berufserfahrung}}"]);
      const { id, kind, name } = template;
      yield* service.execute({ action: "beginImport", id, kind, name, original });
      yield* service.execute({
        action: "editImport",
        id,
        revision: 1,
        draft: { name, profile, mappings, reviewing: true },
      });
      const proof = yield* service.execute({ action: "checkImport", id, revision: 2 });
      if (proof.type !== "pdf") throw new Error("Missing check");
      expect(proof.data).toContain("Design");
      expect(proof.data).not.toContain("Team");
      expect(yield* service.execute({ action: "approveImport", id, revision: 3 })).toEqual({
        type: "approved",
        template,
      });
      const sql = yield* SqlClient.SqlClient;
      const [record] = yield* sql<{
        fields: string;
        proof: string;
      }>`SELECT fields,proof FROM paperkite_template_checks WHERE templateId=${id}`;
      expect(record?.fields).toContain("Design");
      expect(record?.fields).not.toContain("Team");
      expect(record?.proof).toEqual(proof.data);
      expect(yield* sql`SELECT id FROM paperkite_import_files`).toHaveLength(0);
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
        Documents.layerWithRenderer((_image, _format, bytes) =>
          Effect.succeed(new TextDecoder().decode(bytes)),
        ).pipe(
          Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })),
          Layer.provide(NodeServices.layer),
        ),
      ),
    ),
);

async function example(format: Original["format"]): Promise<Original> {
  const zip = new JSZip();
  if (format === "docx") return word("<w:p><w:r><w:t>Mara Beispiel</w:t></w:r></w:p>");
  if (format === "tex") return tex("Mara Beispiel");
  if (format === "zip") {
    zip.file("letter.tex", Buffer.from(tex("Mara Beispiel").data, "base64"));
  } else {
    const mime = "application/vnd.oasis.opendocument.text";
    zip.file("mimetype", mime);
    zip.file(
      "META-INF/manifest.xml",
      '<m:manifest xmlns:m="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">' +
        '<m:file-entry m:full-path="/" m:media-type="' +
        mime +
        '"/></m:manifest>',
    );
    zip.file(
      "content.xml",
      '<o:document-content xmlns:o="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:t="urn:oasis:names:tc:opendocument:xmlns:text:1.0">' +
        "<o:body><o:text><t:p>Mara Beispiel</t:p></o:text></o:body></o:document-content>",
    );
  }
  return { format, data: await zip.generateAsync({ type: "base64" }) };
}

it.effect.each(["docx", "odt", "tex", "zip"] as const)(
  "keeps %s originals and saved applications intact across failed checks and new releases",
  (format) => {
    let fail = false;
    return Effect.gen(function* () {
      // The test renderer returns the input bytes. JSZip timestamps each rebuilt entry with Date.
      yield* Effect.acquireRelease(
        Effect.sync(() => vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 0, 1) })),
        (timers) => Effect.sync(() => timers.useRealTimers()),
      );
      yield* createApplications;
      yield* createDocuments;
      yield* createImports;
      yield* createTemplateVersions;
      yield* addDocumentBuilds;
      yield* createDocumentPreferences;
      const { execute } = yield* Documents.Documents;
      const original = yield* Effect.promise(() => example(format));
      const hash = (file: Original) =>
        Effect.promise(
          async () =>
            new Uint8Array(await crypto.subtle.digest("SHA-256", Buffer.from(file.data, "base64"))),
        );
      const digest = yield* hash(original);
      const verify = Effect.fn("test.verifyOriginal")(function* (id: string) {
        const response = yield* execute({ action: "original", id });
        if (response.type !== "original") throw new Error("Missing original");
        expect(yield* hash(response.original)).toEqual(digest);
      });
      const baseId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
      const id = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
      const kind = "cv";
      const initial = { action: "beginImport", id: baseId, original, kind, name: "CV" } as const;
      const fields = [{ ...name, entries: ["Archived sample"] }];
      const draft = {
        name: "CV",
        reviewing: true,
        mappings: [mapping],
        profile: { revision: 0, fields },
      };
      expect((yield* execute(initial)).type).toBe("session");
      yield* execute({ action: "editImport", id: baseId, revision: 1, draft });
      yield* execute({ action: "checkImport", id: baseId, revision: 2 });
      expect((yield* execute({ action: "approveImport", id: baseId, revision: 3 })).type).toBe(
        "approved",
      );
      yield* verify(baseId);
      for (const applicationId of [baseId, id]) {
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
      }
      const target = { applicationId: baseId, kind } as const;
      const document = { templateId: baseId, revision: 0, fields };
      expect(yield* execute({ action: "save", ...target, document })).toEqual({ type: "saved" });
      const pdf = { action: "pdf", ...target, revision: 1 } as const;
      const before = yield* execute(pdf);
      expect(before.type).toBe("pdf");
      const profile = { revision: 1, fields: [{ ...name, entries: ["Changed profile"] }] };
      yield* execute({ action: "profile", profile });
      const start = yield* execute({ action: "reviseTemplate", id, baseId });
      if (start.type !== "session") throw new Error("Revision missing");
      expect(start.draft.mappings).toEqual([mapping]);
      const revised = {
        ...start.draft,
        mappings: [{ ...mapping, match: "Mara", label: "Applicant" }],
      };
      yield* execute({ action: "editImport", id, revision: 1, draft: revised });
      fail = true;
      expect(yield* execute({ action: "checkImport", id, revision: 2 })).toEqual({
        type: "error",
        reason: "renderer",
      });
      const release = { action: "approveImport", id, revision: 2, comparedWith: baseId } as const;
      expect(yield* execute(release)).toEqual({ type: "error", reason: "conflict" });
      yield* verify(baseId);
      fail = false;
      expect((yield* execute({ action: "checkImport", id, revision: 2 })).type).toBe("pdf");
      expect(yield* execute({ action: "approveImport", id, revision: 3 })).toEqual({
        type: "error",
        reason: "conflict",
      });
      expect(yield* execute({ ...release, revision: 3 })).toMatchObject({
        type: "approved",
        template: { id, version: 2, baseId },
      });
      yield* verify(baseId);
      yield* verify(id);
      expect(yield* execute({ action: "template", id })).toMatchObject({
        type: "template",
        mappings: revised.mappings,
        fields: [{ ...fields[0], label: "Applicant" }],
        sourceChanged: false,
      });
      expect(yield* execute({ action: "library", ...target })).toMatchObject({
        library: {
          document: { ...document, revision: 1 },
          profile: { ...profile, revision: 2 },
        },
      });
      expect(yield* execute(pdf)).toEqual(before);
      const next = yield* execute({ action: "open", applicationId: id, kind, templateId: id });
      if (next.type !== "fields") throw new Error("No fields");
      expect(next.fields[0]).toMatchObject({ label: "Applicant", entries: ["Changed profile"] });
      expect(
        yield* execute({
          action: "save",
          applicationId: id,
          kind,
          document: { templateId: id, revision: 0, fields: next.fields },
        }),
      ).toEqual({ type: "saved" });
      expect(yield* execute({ action: "library", applicationId: id, kind })).toMatchObject({
        library: { document: { templateId: id } },
      });
    }).pipe(
      Effect.provide(
        Documents.layerWithRenderer((_image, _format, bytes) =>
          fail
            ? Effect.fail("renderer" as const)
            : Effect.succeed(Buffer.from(bytes).toString("base64")),
        ).pipe(
          Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })),
          Layer.provide(NodeServices.layer),
        ),
      ),
    );
  },
);

it("keeps the original address, formats DACH fields and never fills the recipient from the profile", () => {
  const values = (key: string, value: string) => ({ key, label: key, entries: [value] });
  const defaults = defaultFields(suggestions(["{{Adresse}}", "{{PLZ}}", "{{Empfängeranschrift}}"]));
  const address = values("address", "c/o Studio\n  Nord 3\n04103 Leipzig\n");
  const application = { company: "Studio", position: "Design", contact: "Alex" };
  for (const [code, city, country] of [
    ["01067", "Dresden", "Deutschland"],
    ["1010", "Wien", "Österreich"],
    ["8001", "Zürich", "Schweiz"],
  ] as const) {
    const parts = [
      values("street", "Beispielweg"),
      values("houseNumber", "3a"),
      values("addressExtra", "c/o Studio"),
      values("postalCode", code),
      values("city", city),
      values("country", country),
    ];
    expect(populate(defaults, [address, ...parts], application)[0]?.entries).toEqual(
      address.entries,
    );
    expect(
      populate(defaults, [{ ...address, structured: true }, ...parts], application).map(
        (f) => f.entries[0],
      ),
    ).toEqual([
      "Beispielweg 3a\nc/o Studio\n" + code + " " + city + "\n" + country,
      code,
      "{{Empfängeranschrift}}",
    ]);
  }
  expect(validProfile([values("recipientAddress", "Separate")])).toBe(false);
});

function sampleInk(tone = 0) {
  const png = new PNG({ width: 80, height: 20 });
  png.data.fill(tone);
  for (let x = 0; x < 80; x++) png.data[4 * ((x % 20) * 80 + x) + 3] = 255;
  return PNG.sync.write(png).toString("base64");
}

it.each(["docx", "odt", "tex", "zip"] as const)(
  "inserts an image only for an assigned %s signature and never rewrites the original",
  async (format) => {
    const original = await example(format);
    const source = await readSource(original);
    const signature = sampleInk();
    const mappings = [{ ...mapping, source: "signature" as const }];
    const fields = defaultFields(mappings);
    await expect(source.populate(mappings, fields)).rejects.toThrow("Missing signature");
    const filled = await JSZip.loadAsync(
      await source.populate(mappings, [{ ...fields[0]!, signature }]),
    );
    const [image] = filled.file(/paperkite-signature\.png$/);
    expect(await image?.async("base64")).toBe(signature);
    if (format === "odt") {
      expect(await filled.file("META-INF/manifest.xml")!.async("string")).toContain(
        "Pictures/paperkite-signature.png",
      );
      expect(await filled.file("content.xml")!.async("string")).toContain(
        'text:anchor-type="as-char"',
      );
    } else if (format === "docx") {
      expect(await filled.file("word/_rels/document.xml.rels")!.async("string")).toContain(
        'Target="media/paperkite-signature.png"',
      );
      expect(await filled.file("word/document.xml")!.async("string")).toContain(
        'cx="1512000" cy="378000"',
      );
    } else
      expect(await filled.file("paperkite-main.tex")!.async("string")).toContain(
        "width=42mm,height=15mm,keepaspectratio",
      );
    const clean = await source.populate([mapping], [name]);
    if (format === "tex") expect(new TextDecoder().decode(clean)).toContain(mapping.match);
    else expect((await JSZip.loadAsync(clean)).file(/paperkite-signature/)).toHaveLength(0);
    expect((await readSource(original)).segments).toEqual([mapping.match]);
  },
);

it.effect(
  "retains a missing-signature draft, pins the checked sample and never silently re-signs a saved CV",
  () =>
    Effect.gen(function* () {
      yield* createApplications;
      yield* createDocuments;
      yield* createImports;
      yield* createTemplateVersions;
      yield* addDocumentBuilds;
      yield* createDocumentPreferences;
      const { execute } = yield* Documents.Documents;
      const id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
      const next = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
      const target = { applicationId: id, kind: "cv" } as const;
      yield* saveApplication({
        id,
        revision: 0,
        company: "Example",
        position: "Test",
        contact: "",
        posting: "",
        deadline: "",
        notes: "",
        status: "draft",
      });
      const signature = {
        key: "signature",
        label: "Unterschrift",
        entries: [""],
        signature: sampleInk(),
      };
      const draft = {
        name: "CV",
        reviewing: true,
        mappings: suggestions(["{{Unterschrift}}"]),
        profile: { revision: 0, fields: [name] },
      };
      const original = tex("{{Unterschrift}}");
      const error = { type: "error", reason: "signature" };
      expect(
        (yield* execute({ action: "beginImport", id, original, kind: target.kind, name: "CV" }))
          .type,
      ).toBe("session");
      yield* execute({ action: "editImport", id, revision: 1, draft });
      expect(yield* execute({ action: "checkImport", id, revision: 2 })).toEqual(error);
      expect(yield* execute({ action: "resumeImport", id })).toMatchObject({
        draft,
        revision: 2,
        proof: null,
      });
      for (const bad of ["invalid", sampleInk(255), signature.signature.slice(0, -8)]) {
        expect(
          yield* execute({
            action: "profile",
            profile: { revision: 0, fields: [{ ...signature, signature: bad }] },
          }),
        ).toEqual(error);
      }
      const fields = [signature];
      yield* execute({
        action: "editImport",
        id,
        revision: 2,
        draft: { ...draft, profile: { revision: 0, fields } },
      });
      expect((yield* execute({ action: "checkImport", id, revision: 3 })).type).toBe("pdf");
      expect((yield* execute({ action: "approveImport", id, revision: 4 })).type).toBe("approved");
      const document = { templateId: id, revision: 0, fields };
      expect((yield* execute({ action: "save", ...target, document })).type).toBe("saved");
      const replacement = { ...signature, signature: sampleInk(88) };
      expect(
        (yield* execute({ action: "profile", profile: { revision: 1, fields: [replacement] } }))
          .type,
      ).toBe("saved");
      const open = { action: "open", ...target, templateId: id } as const;
      expect(yield* execute(open)).toEqual({ type: "fields", fields: [replacement] });
      expect(yield* execute({ action: "reviseTemplate", id: next, baseId: id })).toMatchObject({
        baseHasSignature: true,
      });
      yield* execute({ action: "checkImport", id: next, revision: 1 });
      yield* execute({ action: "approveImport", id: next, revision: 2, comparedWith: id });
      expect(yield* execute({ action: "template", id: next })).toMatchObject({ fields });
      yield* execute({ action: "profile", profile: { revision: 2, fields: [] } });
      expect(yield* execute({ action: "library", ...target })).toMatchObject({
        library: { document: { fields }, profile: { fields: [] } },
      });
      expect((yield* execute({ action: "pdf", ...target, revision: 1 })).type).toBe("pdf");
      const empty = yield* execute(open);
      if (empty.type !== "fields") throw new Error("Missing draft");
      expect(
        yield* execute({
          action: "save",
          ...target,
          document: { ...document, revision: 1, fields: empty.fields },
        }),
      ).toEqual(error);
      expect(
        (yield* execute({
          action: "save",
          ...target,
          document: { ...document, revision: 1, fields: [replacement] },
        })).type,
      ).toBe("saved");
      expect(yield* execute({ action: "original", id })).toEqual({ type: "original", original });
    }).pipe(
      Effect.provide(
        Documents.layerWithRenderer((_image, format) =>
          format === "zip" ? Effect.succeed("proof") : Effect.fail("renderer" as const),
        ).pipe(
          Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })),
          Layer.provide(NodeServices.layer),
        ),
      ),
    ),
);
it("retains unique assignments after missing files are supplied and rejects ambiguous matches", () => {
  expect(relocateMappings(["New", mapping.match], [mapping])).toEqual([{ ...mapping, index: 1 }]);
  expect(relocateMappings([mapping.match, mapping.match], [mapping])).toBeNull();
  expect(relocateMappings([mapping.match + " " + mapping.match], [mapping])).toBeNull();
  expect(relocateMappings(["New"], [mapping])).toBeNull();
});

it("preserves Word breaks and tabs without grouping separate lines into one field", async () => {
  const doc = await word(
    "<w:p><w:r><w:t>Alex</w:t><w:tab/><w:t>A</w:t><w:br/><w:t>B</w:t><w:cr/><w:t>C</w:t></w:r></w:p>",
  );
  const source = await readSource(doc, null);
  expect(source.segments).toEqual(["Alex", "A", "B", "C"]);
  expect((await readSource(doc, null, { legacy: true })).segments).toEqual(["AlexABC"]);
  const bytes = await source.populate([{ ...mapping, index: 2, match: "B" }], [name]);
  expect(
    (await readSource({ ...doc, data: Buffer.from(bytes).toString("base64") })).segments,
  ).toEqual(["Alex", "A", "Mara Beispiel", "C"]);
});

it.effect(
  "ties script consent to a revision and resets the proof on engine and source changes",
  () =>
    Effect.gen(function* () {
      yield* createApplications;
      yield* createDocuments;
      yield* createImports;
      yield* createTemplateVersions;
      yield* addDocumentBuilds;
      yield* createDocumentPreferences;
      const service = yield* Documents.Documents;
      const id = "dfaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
      const archive = new JSZip();
      archive.file("a.tex", Buffer.from(tex(mapping.match).data, "base64"));
      archive.file("b.tex", Buffer.from(tex("Second").data, "base64"));
      archive.file("build.sh", "exit 1");
      const original = {
        format: "zip" as const,
        data: yield* Effect.promise(() => archive.generateAsync({ type: "base64" })),
      };
      const begin = yield* service.execute({
        action: "beginImport",
        id,
        name: "Example",
        kind: "cv",
        original,
      });
      expect(begin).toMatchObject({ type: "session", main: null });
      const allow = { action: "enableScript", id, revision: 1, confirmed: true } as const;
      expect(yield* service.execute(allow)).toEqual({ type: "error", reason: "invalid" });
      expect(
        yield* service.execute({ action: "selectRoot", id, revision: 1, main: "a.tex" }),
      ).toMatchObject({ script: "exit 1", build: { engine: "pdflatex" } });
      const draft = {
        mappings: [mapping],
        name: "Test",
        reviewing: true,
        profile: { revision: 0, fields: [name] },
      };
      yield* service.execute({ action: "editImport", id, revision: 2, draft });
      expect(yield* service.execute(allow)).toEqual({ type: "error", reason: "conflict" });
      expect(yield* service.execute({ ...allow, revision: 3 })).toMatchObject({
        type: "session",
        build: { engine: "script" },
        draft,
      });
      expect(yield* service.execute({ action: "checkImport", id, revision: 4 })).toEqual({
        type: "pdf",
        data: "script",
      });
      expect(
        yield* service.execute({ action: "setEngine", id, revision: 5, engine: "xelatex" }),
      ).toMatchObject({ build: { engine: "xelatex" }, draft, proof: null });
      expect(yield* service.execute({ action: "approveImport", id, revision: 6 })).toMatchObject({
        type: "error",
      });
      yield* service.execute({ ...allow, revision: 6 });
      expect(
        yield* service.execute({ action: "replaceImport", id, original, revision: 7 }),
      ).toMatchObject({ build: { engine: "pdflatex" }, proof: null });
      yield* service.execute({ action: "selectRoot", id, main: "a.tex", revision: 8 });
      yield* service.execute({ ...allow, revision: 9 });
      expect(
        yield* service.execute({ action: "selectRoot", id, main: "b.tex", revision: 10 }),
      ).toMatchObject({ build: { engine: "pdflatex" }, proof: null });
    }).pipe(
      Effect.provide(
        Documents.layerWithRenderer((_image, _format, bytes, build) =>
          Effect.gen(function* () {
            const output = yield* Effect.promise(() => JSZip.loadAsync(bytes));
            expect(!!output.file("build.sh")).toBe(build?.engine === "script");
            return build?.engine ?? "";
          }),
        ).pipe(
          Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })),
          Layer.provide(NodeServices.layer),
        ),
      ),
    ),
);
