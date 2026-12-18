import { PackageRecord } from "@paperkite/contracts/packages";
import {
  SubmissionDetails,
  SubmissionRecord,
  validSubmissionDate,
  type SubmissionRequest,
} from "@paperkite/contracts/submissions";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

export const createSubmissions = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE paperkite_submissions(
    id TEXT PRIMARY KEY, applicationId TEXT NOT NULL REFERENCES paperkite_applications(id),
    position INTEGER NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL,
    UNIQUE(applicationId, position))`;
});

const decode = Schema.decodeEffect(Schema.fromJsonString(SubmissionDetails));
const encode = Schema.encodeEffect(Schema.fromJsonString(SubmissionDetails));
const decodePackage = Schema.decodeEffect(Schema.fromJsonString(PackageRecord));
const same = Schema.toEquivalence(SubmissionDetails);
const conflict = Effect.fail("conflict" as const);
const references = Effect.fail("references" as const);
type Row = { id: string; position: number; revision: number; data: string };

export const makeSubmissionStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const requireApplication = Effect.fn("Submissions.requireApplication")(function* (
    applicationId: string,
  ) {
    if (!(yield* sql`SELECT 1 FROM paperkite_applications WHERE id=${applicationId}`).length)
      return yield* conflict;
  });
  const readPackage = Effect.fn("Submissions.readPackage")(function* (
    applicationId: string,
    packageId: string,
  ) {
    const [row] = yield* sql<{
      manifest: string;
    }>`SELECT manifest FROM paperkite_packages WHERE id=${packageId} AND applicationId=${applicationId}`;
    if (!row) return yield* references;
    return yield* decodePackage(row.manifest);
  });
  const list = Effect.fn("Submissions.list")(function* (applicationId: string) {
    yield* requireApplication(applicationId);
    const rows =
      yield* sql<Row>`SELECT id, position, revision, data FROM paperkite_submissions WHERE applicationId=${applicationId} ORDER BY position`;
    const entries = yield* Effect.forEach(rows, (row) =>
      Effect.map(decode(row.data), (data): SubmissionRecord => ({
        id: row.id,
        position: row.position,
        revision: row.revision,
        ...data,
      })),
    );
    const ids = new Set(
      entries.flatMap((e) =>
        e.documents.mode === "pdfs" ? e.documents.files.map((f) => f.packageId) : [],
      ),
    );
    const packages = yield* Effect.forEach([...ids], (id) => readPackage(applicationId, id));
    return { type: "state" as const, entries, packages };
  });
  const save = Effect.fn("Submissions.save")(function* (
    request: Extract<SubmissionRequest, { action: "save" }>,
  ) {
    const { applicationId, id, position, revision, date, channel, documents } = request;
    if (!validSubmissionDate(date)) return yield* Effect.fail("date" as const);
    yield* requireApplication(applicationId);
    const details: SubmissionDetails = { date, channel, documents };
    const [row] = yield* sql<
      Row & { applicationId: string }
    >`SELECT * FROM paperkite_submissions WHERE id=${id}`;
    if (row && (row.applicationId !== applicationId || row.position !== position))
      return yield* conflict;
    // A lost response can be confirmed only for the exact revision and choices of that write.
    if (row?.revision === revision + 1 && same(yield* decode(row.data), details))
      return {
        type: "saved" as const,
        record: { id, position, revision: row.revision, ...details },
      };
    if (row ? row.revision !== revision : revision !== 0) return yield* conflict;
    // Two tabs may both have started with an empty list. A new ID alone does not
    // imply that the second tab intended to submit another set of documents.
    const [existing] = yield* sql<{
      count: number;
      firstDate: string | null;
      earliestFollowUp: string | null;
    }>`
      SELECT COUNT(*) AS count,
        MAX(CASE WHEN position = 0 THEN json_extract(data, '$.date') END) AS firstDate,
        MIN(CASE WHEN position > 0 THEN json_extract(data, '$.date') END) AS earliestFollowUp
      FROM paperkite_submissions WHERE applicationId=${applicationId}`;
    if (!existing || (!row && position !== existing.count)) return yield* conflict;
    const now = yield* DateTime.now;
    const today = DateTime.formatIsoDate(
      DateTime.setZoneOffset(now, request.utcOffsetMinutes * 60_000),
    );
    if (date > today) return yield* Effect.fail("date" as const);
    if (
      position === 0
        ? existing.earliestFollowUp && date > existing.earliestFollowUp
        : existing.firstDate && date < existing.firstDate
    )
      return yield* Effect.fail("order" as const);
    if (documents.mode === "pdfs") {
      const used = new Set<string>();
      const packages = new Map<string, PackageRecord>();
      for (const file of documents.files) {
        const key = file.packageId + ":" + file.index;
        if (used.has(key)) return yield* references;
        used.add(key);
        const record =
          packages.get(file.packageId) ?? (yield* readPackage(applicationId, file.packageId));
        packages.set(file.packageId, record);
        if (
          !record.plan.outputs[file.index] ||
          !record.files[file.index] ||
          !(yield* sql`SELECT 1 FROM paperkite_package_pdfs WHERE packageId=${file.packageId} AND position=${file.index}`)
            .length
        )
          return yield* references;
      }
    }
    const data = yield* encode(details);
    if (row) {
      const updated =
        yield* sql`UPDATE paperkite_submissions SET revision=${revision + 1}, data=${data} WHERE id=${id} AND applicationId=${applicationId} AND revision=${revision} RETURNING id`;
      if (!updated.length) return yield* conflict;
    } else {
      const inserted =
        yield* sql`INSERT INTO paperkite_submissions (id, applicationId, position, revision, data)
          VALUES(${id},${applicationId},${position},1,${data}) ON CONFLICT DO NOTHING RETURNING id`;
      if (!inserted.length) return yield* conflict;
    }
    return { type: "saved" as const, record: { id, position, revision: revision + 1, ...details } };
  });
  return {
    list: (applicationId: string) => sql.withTransaction(list(applicationId)),
    save: (request: Extract<SubmissionRequest, { action: "save" }>) =>
      sql.withTransaction(save(request)),
  };
});
