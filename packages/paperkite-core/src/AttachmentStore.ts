import * as Arr from "effect/Array";
import {
  maxSelection,
  pageNumbers,
  type Attachment,
  type AttachmentCategory,
  type LibraryAttachment,
  type AttachmentRequest,
  type SelectedAttachment,
} from "@paperkite/contracts/attachments";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export const createAttachments = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE paperkite_attachments(
    id TEXT PRIMARY KEY, applicationId TEXT REFERENCES paperkite_applications(id),
    name TEXT NOT NULL, format TEXT NOT NULL, size INTEGER NOT NULL, pageCount INTEGER NOT NULL,
    digest TEXT NOT NULL, data BLOB NOT NULL)`;
  yield* sql`CREATE UNIQUE INDEX paperkite_attachment_content ON paperkite_attachments(COALESCE(applicationId,''),digest)`;
  yield* sql`CREATE TABLE paperkite_attachment_lists(
    applicationId TEXT PRIMARY KEY REFERENCES paperkite_applications(id),revision INTEGER NOT NULL)`;
  yield* sql`CREATE TABLE paperkite_attachment_choices(
    applicationId TEXT REFERENCES paperkite_attachment_lists(applicationId),fileId TEXT REFERENCES paperkite_attachments(id),
    position INTEGER NOT NULL,pages TEXT NOT NULL,PRIMARY KEY(applicationId,fileId),UNIQUE(applicationId,position))`;
  yield* sql`CREATE INDEX paperkite_attachment_uses ON paperkite_attachment_choices(fileId)`;
});

export const addAttachmentMetadata = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`ALTER TABLE paperkite_attachments ADD COLUMN category TEXT NOT NULL DEFAULT 'other'`;
  yield* sql`ALTER TABLE paperkite_attachments ADD COLUMN metadataRevision INTEGER NOT NULL DEFAULT 0`;
});

const conflict = Effect.fail("conflict" as const);
type Change = Exclude<
  AttachmentRequest,
  { action: "list" | "upload" | "read" | "delete" | "edit" }
>;

export const makeAttachmentStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const ensureApplication = Effect.fn("Attachments.ensureApplication")(function* (
    applicationId: string,
  ) {
    const [row] = yield* sql`SELECT id FROM paperkite_applications WHERE id=${applicationId}`;
    if (!row) return yield* conflict;
  });
  const list = Effect.fn("Attachments.list")(function* (applicationId: string | null) {
    if (applicationId) yield* ensureApplication(applicationId);
    const [row] = yield* sql<{
      revision: number;
    }>`SELECT revision FROM paperkite_attachment_lists WHERE applicationId=${applicationId}`;
    const library =
      yield* sql<LibraryAttachment>`SELECT f.id,f.name,f.format,f.size,f.pageCount,f.applicationId,f.category,f.metadataRevision,
        (SELECT COUNT(*) FROM paperkite_attachment_choices c WHERE c.fileId=f.id) AS usageCount
        FROM paperkite_attachments f WHERE f.applicationId IS NULL ORDER BY f.rowid DESC`;
    const selection =
      yield* sql<SelectedAttachment>`SELECT f.id,f.name,f.format,f.size,f.pageCount,f.applicationId,c.pages
      FROM paperkite_attachment_choices c JOIN paperkite_attachments f ON f.id=c.fileId
      WHERE c.applicationId=${applicationId} ORDER BY c.position`;
    return { type: "state" as const, revision: row?.revision ?? 0, library, selection };
  });
  const read = Effect.fn("Attachments.read")(function* (applicationId: string | null, id: string) {
    const [row] = yield* sql<
      Attachment & { data: Uint8Array }
    >`SELECT id,name,format,size,pageCount,applicationId,data
      FROM paperkite_attachments WHERE id=${id} AND (applicationId IS NULL OR applicationId=${applicationId})`;
    return row ?? (yield* conflict);
  });
  const change = Effect.fn("Attachments.change")(function* (request: Change) {
    const { id, applicationId, revision, action } = request;
    yield* ensureApplication(applicationId);
    const advanced =
      revision === 0
        ? yield* sql`INSERT INTO paperkite_attachment_lists VALUES(${applicationId},1) ON CONFLICT DO NOTHING RETURNING revision`
        : yield* sql`UPDATE paperkite_attachment_lists SET revision=revision+1 WHERE applicationId=${applicationId} AND revision=${revision} RETURNING revision`;
    if (!advanced.length) return yield* conflict;
    const rows = [
      ...(yield* sql<{
        fileId: string;
        pages: string;
      }>`SELECT fileId,pages FROM paperkite_attachment_choices WHERE applicationId=${applicationId} ORDER BY position`),
    ];
    const index = rows.findIndex((entry) => entry.fileId === id);
    const [file] = yield* sql<
      Pick<Attachment, "applicationId" | "format" | "pageCount">
    >`SELECT applicationId,format,pageCount FROM paperkite_attachments
      WHERE id=${id} AND (applicationId IS NULL OR applicationId=${applicationId})`;
    if (!file) return yield* conflict;
    if (action === "add") {
      if (index !== -1) return yield* Effect.fail("duplicate" as const);
      if (rows.length >= maxSelection) return yield* Effect.fail("full" as const);
      rows.push({ fileId: id, pages: "" });
    } else {
      if (index < 0) return yield* conflict;
      if (action === "remove") rows.splice(index, 1);
      else if (action === "pages") {
        const pages = pageNumbers(request.pages, file.pageCount);
        if (file.format !== "pdf" || !pages) return yield* Effect.fail("pages" as const);
        rows[index] = {
          fileId: id,
          pages:
            pages.length === file.pageCount && pages.every((p, i) => p === i + 1)
              ? ""
              : request.pages.trim(),
        };
      } else {
        const to = index + (action === "up" ? -1 : 1);
        if (!rows[to]) return yield* conflict;
        [rows[index], rows[to]] = [rows[to]!, rows[index]!];
      }
    }
    yield* sql`DELETE FROM paperkite_attachment_choices WHERE applicationId=${applicationId}`;
    const choices = rows.map((r, position) => ({ ...r, applicationId, position }));
    if (Arr.isArrayNonEmpty(choices))
      yield* sql`INSERT INTO paperkite_attachment_choices ${sql.insert(choices)}`;
    if (action === "remove" && file.applicationId)
      yield* sql`DELETE FROM paperkite_attachments WHERE id=${id} AND applicationId=${applicationId}`;
  });
  const edit = Effect.fn("Attachments.edit")(function* ({
    id,
    name,
    category,
    revision,
  }: Extract<AttachmentRequest, { action: "edit" }>) {
    const [file] = yield* sql<{
      name: string;
    }>`SELECT name FROM paperkite_attachments WHERE id=${id} AND applicationId IS NULL AND metadataRevision=${revision}`;
    if (!file) return yield* conflict;
    const extension = file.name.slice(file.name.lastIndexOf("."));
    if (!name.endsWith(extension) || !name.slice(0, -extension.length).trim())
      return yield* Effect.fail("invalid" as const);
    yield* sql`UPDATE paperkite_attachments SET name=${name},category=${category},metadataRevision=metadataRevision+1 WHERE id=${id}`;
  });
  const upload = Effect.fn("Attachments.upload")(function* (
    file: Attachment & { digest: string; data: Uint8Array },
    revision: number,
    category: AttachmentCategory,
  ) {
    const { applicationId, id } = file;
    const [existing] =
      yield* sql`SELECT id FROM paperkite_attachments WHERE digest=${file.digest} AND applicationId IS ${applicationId}`;
    if (existing) return yield* Effect.fail("duplicate" as const);
    const created =
      yield* sql`INSERT INTO paperkite_attachments ${sql.insert({ ...file, category })} ON CONFLICT DO NOTHING RETURNING id`;
    if (!created.length) return yield* conflict;
    if (applicationId) yield* change({ action: "add", id, applicationId, revision });
  });
  const remove = Effect.fn("Attachments.delete")(function* (
    id: string,
    revision: number | undefined,
  ) {
    const [used] =
      yield* sql`SELECT 1 FROM paperkite_attachment_choices WHERE fileId=${id} LIMIT 1`;
    if (used) return yield* Effect.fail("inUse" as const);
    const removed =
      yield* sql`DELETE FROM paperkite_attachments WHERE id=${id} AND applicationId IS NULL AND metadataRevision=COALESCE(${revision ?? null},metadataRevision) RETURNING id`;
    if (!removed.length) return yield* conflict;
  });
  return {
    list: (app: string | null) => sql.withTransaction(list(app)),
    read,
    change: (request: Change) => sql.withTransaction(change(request)),
    edit: (request: Extract<AttachmentRequest, { action: "edit" }>) =>
      sql.withTransaction(edit(request)),
    upload: (
      file: Attachment & { digest: string; data: Uint8Array },
      revision: number,
      category: AttachmentCategory = "other",
    ) => sql.withTransaction(upload(file, revision, category)),
    remove: (id: string, revision?: number) => sql.withTransaction(remove(id, revision)),
  };
});
