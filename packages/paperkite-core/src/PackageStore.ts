import {
  PackageRecord,
  validatePlan,
  type PackageSource,
  PackagePlan,
} from "@paperkite/contracts/packages";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

export const createPackages = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE paperkite_packages(
 id TEXT PRIMARY KEY,applicationId TEXT NOT NULL REFERENCES paperkite_applications(id),manifest TEXT NOT NULL)`;
  yield* sql`CREATE INDEX paperkite_packages_by_application ON paperkite_packages(applicationId)`;
  yield* sql`CREATE TABLE paperkite_package_pdfs(
 packageId TEXT NOT NULL REFERENCES paperkite_packages(id),position INTEGER NOT NULL,
 data BLOB NOT NULL, PRIMARY KEY(packageId,position))`;
});

const samePlan = Schema.toEquivalence(PackagePlan);
const decode = Schema.decodeEffect(Schema.fromJsonString(PackageRecord));
const encode = Schema.encodeEffect(Schema.fromJsonString(PackageRecord));
const conflict = Effect.fail("conflict" as const);
const pageSize = 5;

export const makePackageStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Only explicitly selected attachments and saved application revisions can enter a package.
  const sources = Effect.fn("Packages.sources")(function* (applicationId: string) {
    const [app] = yield* sql`SELECT 1 FROM paperkite_applications WHERE id=${applicationId}`;
    if (!app) return yield* conflict;
    const documents =
      yield* sql<PackageSource>`SELECT kind AS key,CAST(revision AS TEXT) AS version,kind AS name,
     'pdf' AS format,NULL AS pageCount,'' AS pages,NULL AS size
     FROM paperkite_documents WHERE applicationId=${applicationId} ORDER BY kind`;
    const files =
      yield* sql<PackageSource>`SELECT a.id AS key,a.digest || ':' || c.pages AS version,a.name,a.format,a.pageCount,c.pages,a.size
     FROM paperkite_attachment_choices c JOIN paperkite_attachments a ON a.id=c.fileId
     WHERE c.applicationId=${applicationId} AND (a.applicationId IS NULL OR a.applicationId=c.applicationId) ORDER BY c.position`;
    return [...documents, ...files];
  });
  const list = Effect.fn("Packages.list")(function* (applicationId: string, before: string | null) {
    const current = yield* sources(applicationId);
    const rows = yield* sql<{
      manifest: string;
    }>`SELECT manifest FROM paperkite_packages WHERE applicationId=${applicationId}
    AND (${before} IS NULL OR rowid < (SELECT rowid FROM paperkite_packages WHERE id=${before} AND applicationId=${applicationId}))
    ORDER BY rowid DESC LIMIT ${pageSize + 1}`;
    const history = yield* Effect.forEach(rows.slice(0, pageSize), (row) => decode(row.manifest));
    return { type: "state" as const, sources: current, history, more: rows.length > pageSize };
  });
  const existing = Effect.fn("Packages.existing")(function* (
    applicationId: string,
    id: string,
    plan: PackagePlan,
  ) {
    const [row] = yield* sql<{
      manifest: string;
    }>`SELECT manifest FROM paperkite_packages WHERE id=${id} AND applicationId=${applicationId}`;
    if (!row) return null;
    const record = yield* decode(row.manifest);
    if (!samePlan(record.plan, plan)) return yield* conflict;
    return record;
  });
  const save = Effect.fn("Packages.save")(function* (
    applicationId: string,
    record: PackageRecord,
    files: readonly Uint8Array[],
  ) {
    const current = yield* sources(applicationId);
    if (validatePlan(record.plan, current) || files.length !== record.plan.outputs.length)
      return yield* conflict;
    const manifest = yield* encode(record);
    const inserted =
      yield* sql`INSERT INTO paperkite_packages VALUES(${record.id},${applicationId},${manifest}) ON CONFLICT DO NOTHING RETURNING id`;
    if (!inserted.length) return yield* conflict;
    for (const [index, bytes] of files.entries()) {
      yield* sql`INSERT INTO paperkite_package_pdfs VALUES(${record.id},${index},${bytes})`;
    }
  });
  const read = Effect.fn("Packages.read")(function* (
    applicationId: string,
    id: string,
    index: number,
  ) {
    const [row] = yield* sql<{
      data: Uint8Array;
    }>`SELECT f.data FROM paperkite_package_pdfs f JOIN paperkite_packages p ON p.id=f.packageId
    WHERE p.applicationId=${applicationId} AND p.id=${id} AND f.position=${index}`;
    return row?.data ?? (yield* conflict);
  });
  return {
    sources,
    existing,
    read,
    list: (app: string, before: string | null) => sql.withTransaction(list(app, before)),
    save: (app: string, record: PackageRecord, files: readonly Uint8Array[]) =>
      sql.withTransaction(save(app, record, files)),
  };
});
