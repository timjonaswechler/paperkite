import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { AttachmentRequest, pageNumbers } from "@paperkite/contracts/attachments";
import {
  addAttachmentMetadata,
  createAttachments,
  makeAttachmentStore,
} from "@paperkite/core/AttachmentStore";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { createApplications, saveApplication } from "./Applications.ts";
import * as Attachments from "./Attachments.ts";

const isRequest = Schema.is(AttachmentRequest);
const first = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const second = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const shared = {
  id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
  name: "Notes.PDF",
  format: "pdf" as const,
  applicationId: null,
  pageCount: 4,
  size: 2,
  digest: "one",
  data: new Uint8Array([0, 255]),
};
const local = {
  ...shared,
  id: "dddddddd-dddd-dddd-dddd-dddddddddddd",
  name: "Photo.png",
  format: "png" as const,
  applicationId: first,
  pageCount: 1,
  digest: "two",
};

it("keeps the explicit PDF page order and rejects overlaps and out-of-bounds pages", () => {
  expect(pageNumbers(" 4, 1 – 2 ", 4)).toEqual([4, 1, 2]);
  expect(pageNumbers("", 3)).toEqual([1, 2, 3]);
  for (const s of ["2-1", "5", "1,0", "-1", "2,2", "1-3,3-4", "1,", "1;2", "1-1000000000"])
    expect(pageNumbers(s, 4)).toBeNull();
  const upload = { ...shared, revision: 0, action: "upload", data: "AAA=" };
  expect(isRequest(upload)).toBe(true);
  for (const name of ["../example.pdf", "x.exe", "a.pdf\n", "doc.pdf.html", "a\\b.png"])
    expect(isRequest({ ...upload, name })).toBe(false);
});

const setup = Effect.gen(function* () {
  yield* createApplications;
  yield* createAttachments;
  yield* addAttachmentMetadata;
  for (const id of [first, second])
    yield* saveApplication({
      id,
      revision: 0,
      company: "Example",
      position: "Role",
      contact: "",
      deadline: "",
      status: "draft",
      notes: "",
      posting: "",
    });
  return yield* makeAttachmentStore;
});
const dependencies = Attachments.layer.pipe(
  Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })),
  Layer.provide(NodeServices.layer),
);

it.effect(
  "shares immutable originals with independent ordered selections and protects in-use files",
  () =>
    Effect.gen(function* () {
      const store = yield* setup;
      yield* store.upload(shared, 0);
      expect(yield* Effect.flip(store.upload({ ...shared, id: second }, 0))).toBe("duplicate");
      const selection = { id: shared.id, applicationId: first };
      yield* store.change({ ...selection, action: "add", revision: 0 });
      yield* store.change({ ...selection, applicationId: second, action: "add", revision: 0 });
      yield* store.change({ ...selection, action: "pages", revision: 1, pages: "3,1" });
      yield* store.upload(local, 2);
      yield* store.change({ ...selection, action: "down", revision: 3 });
      const snapshot = yield* store.list(first);
      expect(snapshot.selection.map(({ id, pages }) => [id, pages])).toEqual([
        [local.id, ""],
        [shared.id, "3,1"],
      ]);
      expect(snapshot.library).toHaveLength(1);
      expect(snapshot.library[0]).not.toHaveProperty("data");
      expect((yield* store.list(second)).selection.map((f) => f.pages)).toEqual([""]);
      expect(yield* Effect.flip(store.change({ ...selection, action: "up", revision: 3 }))).toBe(
        "conflict",
      );
      expect(
        yield* Effect.flip(
          store.change({ ...selection, action: "pages", revision: 4, pages: "8" }),
        ),
      ).toBe("pages");
      expect(yield* store.list(first)).toEqual(snapshot);
      yield* store.change({ ...selection, action: "up", revision: 4 });
      yield* store.change({ ...selection, action: "remove", revision: 5 });
      expect(yield* Effect.flip(store.remove(shared.id))).toBe("inUse");
      expect(Array.from((yield* store.read(null, shared.id)).data)).toEqual([0, 255]);
      yield* store.change({ ...selection, applicationId: second, action: "remove", revision: 1 });
      yield* store.remove(shared.id);
      expect((yield* store.list(null)).library).toEqual([]);
    }).pipe(Effect.provide(dependencies)),
);

it.effect(
  "isolates single-application files and rolls back stale uploads, invalid selections and malformed files",
  () =>
    Effect.gen(function* () {
      const store = yield* setup;
      const { execute } = yield* Attachments.Attachments;
      expect(
        yield* execute({
          action: "upload",
          id: local.id,
          applicationId: first,
          revision: 0,
          name: local.name,
          data: "JVBERi0=",
        }),
      ).toEqual({ type: "error", reason: "invalid" });
      expect(yield* Effect.flip(store.upload(local, 1))).toBe("conflict");
      expect(yield* Effect.flip(store.read(first, local.id))).toBe("conflict");
      yield* store.upload(local, 0);
      expect((yield* store.list(null)).library).toEqual([]);
      for (const applicationId of [null, second])
        expect(yield* Effect.flip(store.read(applicationId, local.id))).toBe("conflict");
      expect(
        yield* Effect.flip(
          store.change({ action: "add", id: local.id, applicationId: second, revision: 0 }),
        ),
      ).toBe("conflict");
      const selection = { id: local.id, applicationId: first, revision: 1 };
      expect(yield* execute({ ...selection, action: "pages", pages: "1" })).toEqual({
        type: "error",
        reason: "pages",
      });
      expect(yield* execute({ ...selection, action: "read", pages: "" })).toEqual({
        type: "file",
        data: "AP8=",
      });
      yield* store.change({ ...selection, action: "remove" });
      expect(yield* Effect.flip(store.read(first, local.id))).toBe("conflict");
    }).pipe(Effect.provide(dependencies)),
);

it.effect("counts uses without exposing file bytes and protects concurrent library edits", () =>
  Effect.gen(function* () {
    const store = yield* setup;
    const { execute } = yield* Attachments.Attachments;
    yield* store.upload(shared, 0, "employment");
    yield* store.upload(local, 0);
    for (const applicationId of [first, second])
      yield* store.change({
        action: "add",
        applicationId,
        id: shared.id,
        revision: applicationId === first ? 1 : 0,
      });
    yield* store.change({
      action: "pages",
      applicationId: first,
      id: shared.id,
      revision: 2,
      pages: "3,1",
    });
    const item = (yield* store.list(null)).library[0]!;
    expect(item).toMatchObject({ category: "employment", usageCount: 2, metadataRevision: 0 });
    expect(item).not.toHaveProperty("data");
    const edit = {
      action: "edit",
      id: item.id,
      name: "Master.PDF",
      category: "education",
      revision: 0,
    } as const;
    expect(yield* execute({ ...edit, id: local.id, name: "Photo.png" })).toEqual({
      type: "error",
      reason: "conflict",
    });
    expect(yield* execute({ ...edit, name: "Master.png" })).toEqual({
      type: "error",
      reason: "invalid",
    });
    expect(yield* execute(edit)).toEqual({ type: "saved" });
    expect(yield* execute({ ...edit, name: "Older.PDF" })).toEqual({
      type: "error",
      reason: "conflict",
    });
    expect((yield* store.list(null)).library[0]).toMatchObject({
      name: "Master.PDF",
      category: "education",
      usageCount: 2,
      metadataRevision: 1,
    });
    expect((yield* store.list(first)).selection[1]).toMatchObject({
      name: "Master.PDF",
      pages: "3,1",
    });
    expect(Array.from((yield* store.read(null, item.id)).data)).toEqual([0, 255]);
    yield* store.change({ action: "remove", id: item.id, applicationId: first, revision: 3 });
    expect((yield* store.list(null)).library[0]?.usageCount).toBe(1);
    yield* store.change({ action: "remove", id: item.id, applicationId: second, revision: 1 });
    expect(yield* execute({ action: "delete", id: item.id, revision: 0 })).toEqual({
      type: "error",
      reason: "conflict",
    });
    expect(yield* execute({ action: "delete", id: item.id, revision: 1 })).toEqual({
      type: "saved",
    });
  }).pipe(Effect.provide(dependencies)),
);

it.effect("adds library metadata without rewriting existing originals or page selections", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* createApplications;
    yield* createAttachments;
    yield* saveApplication({
      id: first,
      revision: 0,
      company: "Example",
      position: "Role",
      contact: "",
      deadline: "",
      status: "draft",
      notes: "",
      posting: "",
    });
    yield* sql`INSERT INTO paperkite_attachments ${sql.insert(shared)}`;
    yield* sql`INSERT INTO paperkite_attachment_lists VALUES(${first},3)`;
    yield* sql`INSERT INTO paperkite_attachment_choices VALUES(${first},${shared.id},0,'4,1')`;
    yield* addAttachmentMetadata;
    const store = yield* makeAttachmentStore;
    const state = yield* store.list(first);
    expect(state.revision).toBe(3);
    expect(state.library[0]).toMatchObject({
      category: "other",
      usageCount: 1,
      metadataRevision: 0,
    });
    expect(state.selection[0]).toMatchObject({ id: shared.id, pages: "4,1" });
    expect(Array.from((yield* store.read(null, shared.id)).data)).toEqual([0, 255]);
  }).pipe(Effect.provide(dependencies)),
);
