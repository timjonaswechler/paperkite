import {
  Fields,
  ProfileFields,
  ImportDraft,
  DocumentBuild,
  type ImportSummary,
  Mappings,
  type DocumentKind,
  type Library,
  type Original,
  type Snapshot,
  type Template,
} from "@paperkite/contracts/documents";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { defaultFields, isList, reviewFields, validProfile } from "./Documents.ts";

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
export const createImports = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE paperkite_imports (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, revision INTEGER NOT NULL,
    main TEXT, draft TEXT NOT NULL, proof TEXT
  )`;
  // Keep the large upload out of every keystroke's SQLite write.
  yield* sql`CREATE TABLE paperkite_import_files (
    id TEXT PRIMARY KEY REFERENCES paperkite_imports(id) ON DELETE CASCADE,
    format TEXT NOT NULL, data TEXT NOT NULL
  )`;
  yield* sql`CREATE TABLE paperkite_template_checks (
    templateId TEXT PRIMARY KEY REFERENCES paperkite_templates(id), main TEXT,
    revision INTEGER NOT NULL, fields TEXT NOT NULL, proof TEXT NOT NULL
  )`;
});

// An unversioned template is the first release of its own series. Its ID stays valid.
export const createTemplateVersions = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE paperkite_revision_drafts (
    id TEXT PRIMARY KEY REFERENCES paperkite_imports(id) ON DELETE CASCADE,
    baseId TEXT NOT NULL REFERENCES paperkite_templates(id)
  )`;
  yield* sql`CREATE TABLE paperkite_template_versions (
    id TEXT PRIMARY KEY REFERENCES paperkite_templates(id),
    baseId TEXT NOT NULL REFERENCES paperkite_templates(id),
    seriesId TEXT NOT NULL REFERENCES paperkite_templates(id),
    version INTEGER NOT NULL CHECK(version > 1), UNIQUE(seriesId, version)
  )`;
});

// NULL retains the original reader and renderer defaults for existing versions.
export const addDocumentBuilds = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE paperkite_imports ADD COLUMN build TEXT`;
  yield* sql`ALTER TABLE paperkite_template_checks ADD COLUMN build TEXT`;
});
const buildJson = Schema.fromJsonString(DocumentBuild);
const encodeBuild = Schema.encodeEffect(buildJson);
const decodeBuild = (value: string | null) =>
  value === null
    ? Effect.succeed<{ build?: DocumentBuild }>({})
    : Schema.decodeEffect(buildJson)(value).pipe(Effect.map((build) => ({ build })));

type Ticket = Pick<ImportSummary, "id" | "revision">;
type Pending = Ticket &
  Original & {
    build?: DocumentBuild;
    kind: DocumentKind;
    main: string | null;
    draft: ImportDraft;
    baseId: string | null;
  };
const decodeDraft = Schema.decodeEffect(Schema.fromJsonString(ImportDraft));
const encodeDraft = Schema.encodeEffect(Schema.fromJsonString(ImportDraft));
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
  const summaries = sql`SELECT t.id,t.name,t.kind,o.format,COALESCE(v.version,1) AS version,v.baseId
    FROM paperkite_templates t JOIN paperkite_originals o ON o.id=t.id
    LEFT JOIN paperkite_template_versions v ON v.id=t.id`;
  const templates = (kind: DocumentKind) =>
    sql<Template>`${summaries} WHERE t.kind=${kind} ORDER BY t.rowid DESC`;
  const library = Effect.fn("Documents.library")(function* (
    applicationId: string | null,
    kind: DocumentKind,
  ) {
    const profile = yield* readProfile();
    const document = applicationId ? yield* snapshot(applicationId, kind) : null;
    return { profile, templates: yield* templates(kind), document };
  });
  const template = Effect.fn("Documents.template")(function* (id: string) {
    const [row] = yield* sql<{
      kind: DocumentKind;
      name: string;
      mappings: string;
    }>`SELECT kind,name,mappings FROM paperkite_templates WHERE id=${id}`;
    if (!row) return yield* conflict;
    return { ...row, mappings: yield* decodeMappings(row.mappings) };
  });
  const examples = Effect.fn("Documents.examples")(function* (id: string) {
    const [row] = yield* sql<{
      fields: string;
    }>`SELECT fields FROM paperkite_template_checks WHERE templateId=${id}`;
    return row ? yield* decodeFields(row.fields) : defaultFields((yield* template(id)).mappings);
  });
  const details = Effect.fn("Documents.details")(function* (id: string) {
    const [item] = yield* sql<Template>`${summaries} WHERE t.id=${id}`;
    if (!item) return yield* conflict;
    const [check] = yield* sql<{ proof: string; main: string | null; build: string | null }>`
      SELECT proof,main,build FROM paperkite_template_checks WHERE templateId=${id}`;
    const [changed] = item.baseId
      ? yield* sql`SELECT 1 FROM paperkite_originals a, paperkite_originals b
      WHERE a.id=${id} AND b.id=${item.baseId} AND (a.format<>b.format OR a.data<>b.data)`
      : [];
    return {
      template: item,
      mappings: (yield* template(id)).mappings,
      fields: yield* examples(id),
      main: check?.main ?? null,
      ...(yield* decodeBuild(check?.build ?? null)),
      proof: check?.proof ?? null,
      sourceChanged: !!changed,
    };
  });
  const original = Effect.fn("Documents.original")(function* (id: string) {
    const [row] = yield* sql<
      Original & { main: string | null; build: string | null }
    >`SELECT o.format,o.data,c.main,c.build FROM paperkite_originals o
      LEFT JOIN paperkite_template_checks c ON c.templateId=o.id WHERE o.id=${id}`;
    if (!row) return yield* conflict;
    const { build, ...source } = row;
    return { ...source, ...(yield* decodeBuild(build)) };
  });
  const saveProfile = Effect.fn("Documents.saveProfile")(function* (profile: Library["profile"]) {
    if (!validProfile(profile.fields)) return yield* Effect.fail("invalid" as const);
    // Older string-only profiles remain readable. Assign IDs at the next explicit save.
    const fields = yield* withEntryIds(profile.fields);
    const updated =
      yield* sql`UPDATE paperkite_profile SET fields=${yield* encodeProfile(fields)},revision=revision+1 WHERE id=1 AND revision=${profile.revision} RETURNING id`;
    if (!updated.length) return yield* conflict;
  });
  const imports = (
    kind: DocumentKind,
  ) => sql<ImportSummary>`SELECT id, revision, json_extract(draft,'$.name') AS name
    FROM paperkite_imports WHERE kind=${kind} ORDER BY rowid DESC`;
  const pending = Effect.fn("Documents.pending")(function* (id: string) {
    const [row] = yield* sql<
      Omit<Pending, "draft" | "build"> & {
        build: string | null;
        draft: string;
        proof: string | null;
      }
    >`SELECT * FROM paperkite_imports JOIN paperkite_import_files USING(id)
      LEFT JOIN paperkite_revision_drafts USING(id) WHERE id=${id}`;
    if (!row) return yield* conflict;
    const { build, ...entry } = row;
    return { ...entry, ...(yield* decodeBuild(build)), draft: yield* decodeDraft(row.draft) };
  });
  const putImport = Effect.fn("Documents.putImport")(function* (entry: Pending) {
    const { id, revision, format, data, baseId, ...source } = entry;
    const values = {
      ...source,
      build: entry.build ? yield* encodeBuild(entry.build) : null,
      draft: yield* encodeDraft(entry.draft),
    };
    const changed =
      revision === 0
        ? yield* sql`INSERT INTO paperkite_imports ${sql.insert({ id, ...values, revision: 1 })} ON CONFLICT(id) DO NOTHING RETURNING id`
        : yield* sql`UPDATE paperkite_imports SET ${sql.update(values)}, revision=revision+1,proof=NULL WHERE id=${id} AND revision=${revision} RETURNING id`;
    if (!changed.length) return yield* conflict;
    if (revision === 0 && baseId)
      yield* sql`INSERT INTO paperkite_revision_drafts ${sql.insert({ id, baseId })}`;
    yield* sql`INSERT INTO paperkite_import_files ${sql.insert({ id, format, data })}
      ON CONFLICT(id) DO UPDATE SET data=excluded.data,format=excluded.format`;
  });
  const changeImport = Effect.fn("Documents.changeImport")(function* (
    { id, revision }: Ticket,
    change: { draft: ImportDraft } | { proof: string; build?: DocumentBuild },
  ) {
    const values =
      "draft" in change
        ? { draft: yield* encodeDraft(change.draft), proof: null }
        : {
            proof: change.proof,
            ...(change.build ? { build: yield* encodeBuild(change.build) } : {}),
          };
    const changed =
      yield* sql`UPDATE paperkite_imports SET ${sql.update(values)},revision=revision+1 WHERE id=${id} AND revision=${revision} RETURNING id`;
    if (!changed.length) return yield* conflict;
  });
  const discard = Effect.fn("Documents.discard")(function* ({ id, revision }: Ticket) {
    const removed =
      yield* sql`DELETE FROM paperkite_imports WHERE id=${id} AND revision=${revision} RETURNING id`;
    if (!removed.length) return yield* conflict;
  });
  const checkFields = Effect.fn("Documents.checkFields")(function* ({ baseId, draft }: Pending) {
    const fields = reviewFields(
      draft.mappings,
      baseId ? yield* examples(baseId) : (draft.profile?.fields ?? []),
    );
    // A newly added slot has no archived sample yet. Never reread a mutable profile at approval.
    return fields.map((field) =>
      baseId && field.key === "signature" && !field.signature && draft.signature
        ? { ...field, signature: draft.signature }
        : field,
    );
  });
  const approve = Effect.fn("Documents.approve")(function* (
    ticket: Ticket & { comparedWith?: string },
  ) {
    const entry = yield* pending(ticket.id);
    const { id, kind, format, data, main, draft, proof, revision, baseId } = entry;
    if (!proof || (baseId ? ticket.comparedWith !== baseId : !draft.profile))
      return yield* conflict;
    const fields = yield* checkFields(entry);
    // Consume this exact check once. A competing edit or a profile conflict rolls everything back.
    yield* discard(ticket);
    const { name, mappings } = draft;
    const inserted =
      yield* sql`INSERT INTO paperkite_originals ${sql.insert({ id, format, data })} ON CONFLICT(id) DO NOTHING RETURNING id`;
    if (!inserted.length) return yield* conflict;
    yield* sql`INSERT INTO paperkite_templates ${sql.insert({ id, kind, name, mappings: yield* encodeMappings(mappings) })}`;
    yield* sql`INSERT INTO paperkite_template_checks ${sql.insert({ templateId: id, main, build: entry.build ? yield* encodeBuild(entry.build) : null, revision, fields: yield* encodeFields(fields), proof })}`;
    let version = 1;
    if (baseId) {
      const [base] = yield* sql<{
        seriesId: string;
      }>`SELECT seriesId FROM paperkite_template_versions WHERE id=${baseId}`;
      const seriesId = base?.seriesId ?? baseId;
      const [release] = yield* sql<{
        version: number;
      }>`INSERT INTO paperkite_template_versions (id,baseId,seriesId,version)
        SELECT ${id},${baseId},${seriesId},COALESCE(MAX(version),1)+1 FROM paperkite_template_versions
        WHERE seriesId=${seriesId} RETURNING version`;
      if (!release) return yield* conflict;
      version = release.version;
    } else if (draft.profile) yield* saveProfile(draft.profile);
    return { id, kind, format, name, version, baseId };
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
    templates,
    details,
    checkFields,
    readProfile,
    original,
    template,
    saveProfile,
    imports,
    pending,
    putImport: (entry: Pending) => sql.withTransaction(putImport(entry)),
    changeImport,
    discard,
    approve: (ticket: Ticket & { comparedWith?: string }) => sql.withTransaction(approve(ticket)),
    save,
    snapshot,
  };
});
