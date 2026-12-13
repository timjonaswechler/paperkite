import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  exceedsLimits,
  validatePlan,
  type PackageRecord,
  type PackagePlan,
  type PackageSource,
} from "@paperkite/contracts/packages";
import {
  addAttachmentMetadata,
  createAttachments,
  makeAttachmentStore,
} from "@paperkite/core/AttachmentStore";
import { createDocuments } from "@paperkite/core/DocumentStore";
import { createPackages, makePackageStore } from "@paperkite/core/PackageStore";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { createApplications, saveApplication } from "./Applications.ts";
import { fitPdfs } from "./Packages.ts";

const applicationId = "aaaa1111-1111-1111-1111-111111111111";
const key = "bbbb2222-2222-2222-2222-222222222222";
const source: PackageSource = {
  key,
  version: "abc:",
  name: "Certificate.pdf",
  pageCount: 3,
  format: "pdf",
  size: 9,
  pages: "",
};
const part = { key, version: source.version, pages: "2,1" };
const file = { name: "Report", maxBytes: null, parts: [part] };
const plan: PackagePlan = { maxBytes: null, compact: false, outputs: [file] };

it("rejects ambiguous ZIP paths, invalid page numbers, absent sources and empty outputs", () => {
  expect(validatePlan(plan, [source])).toBeNull();
  for (const name of ["report.PDF", "../Other", "/etc/test", "a\\b", " ", ".pdf"])
    expect(validatePlan({ ...plan, outputs: [file, { ...file, name }] }, [source])).toBe("name");
  expect(validatePlan(plan, [])).toBe("conflict");
  expect(validatePlan({ ...plan, outputs: [{ ...file, parts: [] }] }, [source])).toBe("empty");
  expect(
    validatePlan({ ...plan, outputs: [{ ...file, parts: [{ ...part, pages: "4" }] }] }, [source]),
  ).toBe("pages");
});

it.effect("uses original inputs on every pass and stops as soon as file and total limits fit", () =>
  Effect.gen(function* () {
    const constrained = {
      maxBytes: 140,
      compact: false,
      outputs: [
        { ...file, maxBytes: 70 },
        { ...file, name: "Second" },
      ],
    };
    const originals = [
      { bytes: Buffer.alloc(100), count: 2 },
      { bytes: Buffer.alloc(90), count: 1 },
    ];
    const calls: number[][] = [];
    const { files, total } = yield* fitPdfs(constrained, originals, "", (_, data, dpi) => {
      calls.push([data.length, dpi]);
      return Effect.succeed({
        bytes: Buffer.alloc(data.length === 100 ? (dpi === 200 ? 75 : 60) : 80),
        count: data.length === 100 ? 2 : 1,
      });
    });
    expect(calls).toEqual([
      [100, 200],
      [90, 200],
      [90, 150],
      [100, 150],
    ]);
    expect(total).toBe(140);
    expect(exceedsLimits(constrained, files)).toBe(false);
    expect(exceedsLimits({ ...constrained, maxBytes: 139 }, files)).toBe(true);
    expect(
      exceedsLimits({ ...constrained, outputs: [{ ...file, maxBytes: 59 }, file] }, files),
    ).toBe(true);
    expect(files.map((f) => f.dpi)).toEqual([150, 200]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "keeps earlier files and their source manifests after removal, stale builds and retries",
  () =>
    Effect.gen(function* () {
      yield* createApplications;
      yield* createDocuments;
      yield* createAttachments;
      yield* addAttachmentMetadata;
      yield* createPackages;
      yield* saveApplication({
        id: applicationId,
        revision: 0,
        company: "Example",
        position: "Role",
        contact: "",
        deadline: "",
        status: "draft",
        notes: "PRIVATE",
        posting: "",
      });
      const store = yield* makePackageStore;
      const attachments = yield* makeAttachmentStore;
      yield* attachments.upload(
        {
          id: key,
          name: source.name,
          applicationId,
          format: "pdf",
          size: 9,
          pageCount: 3,
          data: Buffer.alloc(9),
          digest: "abc",
        },
        0,
      );
      const sources = yield* store.sources(applicationId);
      expect(sources).toEqual([source]);
      const record: PackageRecord = {
        id: applicationId,
        created: 123,
        plan,
        sources,
        files: [{ bytes: 2, initial: 2, count: 2, dpi: 0 }],
      };
      const bytes = new Uint8Array([3, 5]);
      yield* store.save(applicationId, record, [bytes]);
      yield* attachments.change({ action: "remove", id: key, applicationId, revision: 1 });
      expect(yield* store.existing(applicationId, record.id, plan)).toEqual(record);
      expect(
        yield* Effect.flip(store.existing(applicationId, record.id, { ...plan, compact: true })),
      ).toBe("conflict");
      expect(yield* Effect.flip(store.save(applicationId, { ...record, id: key }, [bytes]))).toBe(
        "conflict",
      );
      expect((yield* store.list(applicationId, null)).history).toEqual([record]);
      expect(Array.from(yield* store.read(applicationId, record.id, 0))).toEqual([3, 5]);
      expect(yield* Effect.flip(store.read(key, record.id, 0))).toBe("conflict");
    }).pipe(
      Effect.provide(
        NodeSqliteClient.layer({ filename: ":memory:" }).pipe(Layer.provide(NodeServices.layer)),
      ),
    ),
);
