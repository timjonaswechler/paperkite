import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { PackageRecord } from "@paperkite/contracts/packages";
import { SubmissionRequest, validSubmissionDate } from "@paperkite/contracts/submissions";
import {
  addAttachmentMetadata,
  createAttachments,
  makeAttachmentStore,
} from "@paperkite/core/AttachmentStore";
import { createDocuments } from "@paperkite/core/DocumentStore";
import { createPackages, makePackageStore } from "@paperkite/core/PackageStore";
import { createSubmissions } from "@paperkite/core/SubmissionStore";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { createApplications, saveApplication } from "./Applications.ts";
import * as Submissions from "./Submissions.ts";

const app = "aaaaaaaa-1111-1111-1111-111111111111";
const other = "bbbbbbbb-1111-1111-1111-111111111111";
const entry = "cccccccc-1111-1111-1111-111111111111";
const followup = "dddddddd-1111-1111-1111-111111111111";
const file = "eeeeeeee-1111-1111-1111-111111111111";
const application = {
  id: app,
  revision: 0,
  company: "Same company",
  position: "Role A",
  status: "draft" as const,
  contact: "",
  deadline: "",
  posting: "",
  notes: "",
};
const packageId = (index: number) => `0000000${index}-1111-1111-1111-111111111111`;
const setup = Effect.gen(function* () {
  yield* TestClock.setTime(Date.parse("2026-12-17T23:30:00Z"));
  yield* createApplications;
  yield* createDocuments;
  yield* createAttachments;
  yield* addAttachmentMetadata;
  yield* createPackages;
  yield* createSubmissions;
  yield* saveApplication(application);
  yield* saveApplication({ ...application, id: other, position: "Role B" });
  const attachments = yield* makeAttachmentStore;
  yield* attachments.upload(
    {
      id: file,
      applicationId: null,
      name: "Certificate.pdf",
      format: "pdf",
      size: 2,
      pageCount: 2,
      digest: "original",
      data: new Uint8Array([1, 2]),
    },
    0,
  );
  for (const applicationId of [app, other])
    yield* attachments.change({ action: "add", applicationId, revision: 0, id: file });
  const packages = yield* makePackageStore;
  for (let index = 0; index < 8; index++) {
    const applicationId = index === 7 ? other : app;
    const sources = yield* packages.sources(applicationId);
    const record: PackageRecord = {
      id: packageId(index),
      created: index,
      plan: {
        compact: false,
        maxBytes: null,
        outputs: ["Application", "Certificate"].map((name) => ({
          name,
          maxBytes: null,
          parts: [{ key: file, version: "original:", pages: "2" }],
        })),
      },
      sources,
      files: [0, 1].map(() => ({ bytes: 2, initial: 2, count: 1, dpi: 0 })),
    };
    yield* packages.save(applicationId, record, [
      new Uint8Array([index, 0]),
      new Uint8Array([index, 1]),
    ]);
  }
});
const request = {
  action: "save" as const,
  applicationId: app,
  id: entry,
  position: 0,
  revision: 0,
  utcOffsetMinutes: 60,
  date: "2026-12-17",
  channel: "portal" as const,
  documents: { mode: "pdfs" as const, files: [{ packageId: packageId(0), index: 1 }] },
};

const isRequest = Schema.is(SubmissionRequest);

it("checks real calendar dates and rejects structurally ambiguous document choices", () => {
  expect(validSubmissionDate("2024-02-29")).toBe(true);
  for (const date of [
    "2026-02-29",
    "2026-04-31",
    "0000-01-01",
    "2026-13-01",
    "2026-1-01",
    "invalid",
  ])
    expect(validSubmissionDate(date)).toBe(false);
  expect(isRequest({ ...request, documents: { mode: "pdfs", files: [] } })).toBe(false);
  expect(
    isRequest({
      ...request,
      documents: { mode: "pdfs", files: [{ packageId: packageId(0), index: -1 }] },
    }),
  ).toBe(false);
});

it.effect(
  "retains exact PDF subsets across pagination, status changes, retries, corrections and a database reopen",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* fs.makeTempDirectoryScoped();
      const database = () =>
        NodeSqliteClient.layer({ filename: directory + "/submissions.sqlite" }).pipe(
          Layer.provide(NodeServices.layer),
        );
      yield* Effect.gen(function* () {
        yield* setup;
        const { execute } = yield* Submissions.Submissions;
        const packages = yield* makePackageStore;
        const latest = yield* packages.list(app, null);
        expect(latest.more).toBe(true);
        expect(latest.history.some((p) => p.id === packageId(0))).toBe(false);
        const older = yield* packages.list(app, latest.history.at(-1)!.id);
        expect(older.history.some((p) => p.id === packageId(0))).toBe(true);
        expect(yield* execute({ action: "list", applicationId: app })).toMatchObject({
          type: "state",
          entries: [],
        });
        expect(yield* execute(request)).toMatchObject({
          type: "saved",
          record: {
            id: entry,
            date: request.date,
            channel: request.channel,
            documents: request.documents,
            revision: 1,
          },
        });
        expect(yield* execute(request)).toMatchObject({
          type: "saved",
          record: { id: entry, revision: 1 },
        });
        yield* saveApplication({ ...application, revision: 1, status: "interview" });
        expect(
          yield* execute({
            ...request,
            id: followup,
            position: 1,
            date: "2026-12-18",
            documents: { mode: "later" },
          }),
        ).toMatchObject({ type: "saved", record: { revision: 1 } });
        expect(
          yield* execute({
            ...request,
            id: followup,
            position: 1,
            revision: 1,
            channel: "email",
            documents: { mode: "none" },
          }),
        ).toMatchObject({ type: "saved", record: { revision: 2 } });
        expect(
          yield* execute({
            ...request,
            id: followup,
            position: 1,
            revision: 1,
            channel: "email",
            documents: { mode: "none" },
          }),
        ).toMatchObject({ type: "saved", record: { revision: 2 } });
        expect(
          yield* execute({
            ...request,
            id: followup,
            position: 1,
            revision: 1,
            channel: "post",
            documents: { mode: "later" },
          }),
        ).toEqual({ type: "error", reason: "conflict" });
        expect(Array.from(yield* packages.read(app, packageId(0), 1))).toEqual([0, 1]);
      }).pipe(Effect.provide(Submissions.layer.pipe(Layer.provideMerge(database()))));
      yield* Effect.gen(function* () {
        const { execute } = yield* Submissions.Submissions;
        const state = yield* execute({ action: "list", applicationId: app });
        expect(state).toMatchObject({
          type: "state",
          entries: [
            { id: entry, revision: 1, documents: request.documents },
            { id: followup, revision: 2, documents: { mode: "none" }, channel: "email" },
          ],
        });
        if (state.type !== "state") return;
        expect(state.packages.map((p) => p.id)).toEqual([packageId(0)]);
        expect(yield* execute({ action: "list", applicationId: other })).toMatchObject({
          type: "state",
          entries: [],
          packages: [],
        });
        expect(
          yield* execute({ ...request, revision: 1, documents: { mode: "later" } }),
        ).toMatchObject({ type: "saved", record: { id: entry, revision: 2 } });
      }).pipe(Effect.provide(Submissions.layer.pipe(Layer.provideMerge(database()))));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "rejects PDFs and entry IDs from another position at the same company, missing outputs, duplicates and stale edits atomically",
  () =>
    Effect.gen(function* () {
      yield* setup;
      const { execute } = yield* Submissions.Submissions;
      for (const files of [
        [{ packageId: packageId(7), index: 0 }],
        [{ packageId: packageId(0), index: 2 }],
        [...request.documents.files, ...request.documents.files],
      ]) {
        expect(yield* execute({ ...request, documents: { mode: "pdfs", files } })).toEqual({
          type: "error",
          reason: "references",
        });
      }
      expect(yield* execute({ ...request, date: "2026-02-30" })).toEqual({
        type: "error",
        reason: "date",
      });
      expect(yield* execute({ action: "list", applicationId: app })).toMatchObject({
        type: "state",
        entries: [],
      });
      expect(yield* execute({ ...request, date: "2026-12-18", utcOffsetMinutes: -240 })).toEqual({
        type: "error",
        reason: "date",
      });
      expect(yield* execute({ ...request, position: 1 })).toEqual({
        type: "error",
        reason: "conflict",
      });
      yield* execute(request);
      // A second tab starting from an empty list must not accidentally create a follow-up.
      expect(yield* execute({ ...request, id: followup })).toEqual({
        type: "error",
        reason: "conflict",
      });
      expect(yield* execute({ ...request, id: followup, position: 1, date: "2026-12-16" })).toEqual(
        { type: "error", reason: "order" },
      );
      expect(
        yield* execute({ ...request, id: followup, position: 1, date: "2026-12-17" }),
      ).toMatchObject({ type: "saved", record: { position: 1 } });
      expect(yield* execute({ ...request, revision: 1, date: "2026-12-18" })).toEqual({
        type: "error",
        reason: "order",
      });
      expect(yield* execute({ ...request, revision: 1, position: 1 })).toEqual({
        type: "error",
        reason: "conflict",
      });
      expect(
        yield* execute({ ...request, applicationId: other, documents: { mode: "none" } }),
      ).toEqual({ type: "error", reason: "conflict" });
      expect(yield* execute({ ...request, revision: 0, channel: "other" })).toEqual({
        type: "error",
        reason: "conflict",
      });
      expect(yield* execute({ ...request, revision: 1, date: "2026-12-16" })).toMatchObject({
        type: "saved",
        record: { revision: 2 },
      });
      expect(yield* execute({ ...request, revision: 1, channel: "other" })).toEqual({
        type: "error",
        reason: "conflict",
      });
    }).pipe(
      Effect.provide(
        Submissions.layer.pipe(
          Layer.provideMerge(
            NodeSqliteClient.layer({ filename: ":memory:" }).pipe(
              Layer.provide(NodeServices.layer),
            ),
          ),
        ),
      ),
    ),
);
