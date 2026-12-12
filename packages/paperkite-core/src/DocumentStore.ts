import {
  Fields,
  ProfileFields,
  Mappings,
  type DocumentKind,
  type Library,
  type Mapping,
  type Original,
  type Snapshot,
  type Template,
} from "@paperkite/contracts/documents";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { isList, validProfile } from "./Documents.ts";

export const createDocuments = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE paperkite_originals (id TEXT PRIMARY KEY, format TEXT NOT NULL, data TEXT NOT NULL)`;
  yield* sql`CREATE TABLE paperkite_templates (
    id TEXT PRIMARY KEY REFERENCES paperkite_originals(id), kind TEXT NOT NULL, name TEXT NOT NULL, mappings TEXT NOT NULL
  )`;
  yield* sql`CREATE TABLE paperkite_profile (id INTEGER PRIMARY KEY,revision INTEGER NOT NULL,fields TEXT NOT NULL)`;
  yield* sql`INSERT INTO paperkite_profile VALUES(1,0,'[]')`;
  yield* sql`CREATE TABLE paperkite_documents (
    applicationId TEXT REFERENCES paperkite_applications(id), kind TEXT NOT NULL,
    templateId TEXT NOT NULL REFERENCES paperkite_templates(id), revision INTEGER NOT NULL, fields TEXT NOT NULL,
    PRIMARY KEY(applicationId,kind)
  )`;
});

const withEntryIds = Effect.fn("Documents.withEntryIds")(function* (
  fields: Library["profile"]["fields"],
) {
  const random = yield* SecureRandom.SecureRandom;
  return yield* Effect.forEach(fields, (field) =>
    Effect.gen(function* () {
      if (!isList(field.key)) return field;
      const entries = yield* Effect.forEach(field.entries, (entry) =>
        typeof entry === "string"
          ? random.uuidV4().pipe(Effect.map((id) => ({ id, text: entry, note: "" })))
          : Effect.succeed(entry),
      );
      return { ...field, entries };
    }),
  );
}, Effect.provide(SecureRandom.layerWebCrypto));

const decodeProfile = Schema.decodeEffect(Schema.fromJsonString(ProfileFields));
const encodeProfile = Schema.encodeEffect(Schema.fromJsonString(ProfileFields));
const decodeFields = Schema.decodeEffect(Schema.fromJsonString(Fields));
const encodeFields = Schema.encodeEffect(Schema.fromJsonString(Fields));
const decodeMappings = Schema.decodeEffect(Schema.fromJsonString(Mappings));
const encodeMappings = Schema.encodeEffect(Schema.fromJsonString(Mappings));
const conflict = Effect.fail("conflict" as const);

export const makeStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const snapshot = Effect.fn("Documents.snapshot")(function* (
    applicationId: string,
    kind: DocumentKind,
  ) {
    const [row] = yield* sql<{
      templateId: string;
      revision: number;
      fields: string;
    }>`SELECT templateId,revision,fields FROM paperkite_documents WHERE applicationId=${applicationId} AND kind=${kind}`;
    return row ? { ...row, fields: yield* decodeFields(row.fields) } : null;
  });
  const readProfile = Effect.fn("Documents.profile")(function* () {
    const [row] = yield* sql<{
      revision: number;
      fields: string;
    }>`SELECT revision,fields FROM paperkite_profile WHERE id=1`;
    if (!row) return yield* Effect.fail("storage" as const);
    const fields = yield* decodeProfile(row.fields);
    if (!validProfile(fields)) return yield* Effect.fail("storage" as const);
    // Legacy lists get draft identities without writing to storage on read.
    return { revision: row.revision, fields: yield* withEntryIds(fields) };
  });
  const library = Effect.fn("Documents.library")(function* (
    applicationId: string | null,
    kind: DocumentKind,
  ) {
    const templates =
      yield* sql<Template>`SELECT t.id,t.name,t.kind,o.format FROM paperkite_templates t JOIN paperkite_originals o ON o.id=t.id WHERE t.kind=${kind} ORDER BY t.rowid DESC`;
    const profile = yield* readProfile();
    const document = applicationId ? yield* snapshot(applicationId, kind) : null;
    return { profile, templates, document };
  });
  const template = Effect.fn("Documents.template")(function* (id: string) {
    const [row] = yield* sql<{
      kind: DocumentKind;
      mappings: string;
    }>`SELECT kind,mappings FROM paperkite_templates WHERE id=${id}`;
    if (!row) return yield* conflict;
    return { kind: row.kind, mappings: yield* decodeMappings(row.mappings) };
  });
  const original = Effect.fn("Documents.original")(function* (id: string) {
    const [row] = yield* sql<Original>`SELECT format,data FROM paperkite_originals WHERE id=${id}`;
    return row ?? (yield* conflict);
  });
  const saveProfile = Effect.fn("Documents.saveProfile")(function* (profile: Library["profile"]) {
    if (!validProfile(profile.fields)) return yield* Effect.fail("invalid" as const);
    // Older string-only profiles remain readable. Assign IDs at the next explicit save.
    const fields = yield* withEntryIds(profile.fields);
    const updated =
      yield* sql`UPDATE paperkite_profile SET fields=${yield* encodeProfile(fields)},revision=revision+1 WHERE id=1 AND revision=${profile.revision} RETURNING id`;
    if (!updated.length) return yield* conflict;
  });
  const add = Effect.fn("Documents.add")(function* (
    template: Template,
    original: Original,
    mappings: readonly Mapping[],
    profile: Library["profile"],
  ) {
    const { id, kind, name } = template;
    const inserted =
      yield* sql`INSERT INTO paperkite_originals ${sql.insert({ id, ...original })} ON CONFLICT(id) DO NOTHING RETURNING id`;
    if (!inserted.length) return yield* conflict;
    yield* sql`INSERT INTO paperkite_templates ${sql.insert({ id, kind, name, mappings: yield* encodeMappings(mappings) })}`;
    yield* saveProfile(profile);
  });
  const save = Effect.fn("Documents.save")(function* (
    applicationId: string,
    kind: DocumentKind,
    document: Snapshot,
  ) {
    const { templateId, revision } = document;
    const fields = yield* encodeFields(document.fields);
    const updated =
      revision === 0
        ? yield* sql`INSERT INTO paperkite_documents ${sql.insert({ applicationId, kind, templateId, revision: 1, fields })} ON CONFLICT(applicationId,kind) DO NOTHING RETURNING revision`
        : yield* sql`UPDATE paperkite_documents SET templateId=${templateId},revision=revision+1,fields=${fields} WHERE applicationId=${applicationId} AND kind=${kind} AND revision=${revision} RETURNING revision`;
    if (!updated.length) return yield* conflict;
  });
  return {
    library,
    readProfile,
    original,
    template,
    saveProfile,
    importTemplate: (t: Template, o: Original, m: readonly Mapping[], p: Library["profile"]) =>
      sql.withTransaction(add(t, o, m, p)),
    save,
    snapshot,
  };
});
