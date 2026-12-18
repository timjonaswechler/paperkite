import type { SetupChoice, SetupStatus } from "@paperkite/contracts/setup";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export const createSetup = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE paperkite_setup (
    id INTEGER PRIMARY KEY CHECK(id=1),
    decision TEXT NOT NULL CHECK(decision IN ('skipped','completed'))
  )`;
});

export const readSetup = Effect.fn("Setup.read")(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<{
    decision: SetupChoice["decision"] | null;
    existing: number;
    preparing: number;
    profile: number;
    signature: number;
    cv: number;
    cover: number;
    pendingImport: number;
    started: number;
  }>`WITH fields AS (SELECT value FROM paperkite_profile, json_each(fields) WHERE paperkite_profile.id=1)
    SELECT (SELECT decision FROM paperkite_setup WHERE id=1) AS decision,
      EXISTS(SELECT 1 FROM paperkite_applications) AS existing,
      EXISTS(SELECT 1 FROM paperkite_posting_analyses) AS preparing,
      EXISTS(SELECT 1 FROM fields f, json_each(f.value,'$.entries') entry
        WHERE json_extract(f.value,'$.key') <> 'signature'
          AND trim(CASE entry.type WHEN 'object' THEN json_extract(entry.value,'$.text') || json_extract(entry.value,'$.note')
            ELSE entry.value END) <> '') AS profile,
      EXISTS(SELECT 1 FROM fields WHERE json_extract(value,'$.key')='signature' AND length(json_extract(value,'$.signature'))>0) AS signature,
      EXISTS(SELECT 1 FROM paperkite_template_defaults WHERE kind='cv' AND templateId IS NOT NULL) AS cv,
      EXISTS(SELECT 1 FROM paperkite_template_defaults WHERE kind='cover' AND templateId IS NOT NULL) AS cover,
      EXISTS(SELECT 1 FROM paperkite_imports) AS pendingImport,
      (EXISTS(SELECT 1 FROM paperkite_profile WHERE revision>0)
        OR EXISTS(SELECT 1 FROM paperkite_templates)
        OR EXISTS(SELECT 1 FROM paperkite_cover_settings WHERE revision>0)
        OR EXISTS(SELECT 1 FROM paperkite_analysis_settings WHERE revision>0)) AS started`;
  if (!row) return yield* Effect.die("Missing setup status");
  return {
    state: row.existing
      ? "existing"
      : (row.decision ?? (row.started || row.pendingImport || row.preparing ? "started" : "fresh")),
    profile: !!row.profile,
    signature: !!row.signature,
    cv: !!row.cv,
    cover: !!row.cover,
    pendingImport: !!row.pendingImport,
    preparing: !!row.preparing,
  } satisfies SetupStatus;
});

export const finishSetup = Effect.fn("Setup.finish")(function* ({ decision }: SetupChoice) {
  const sql = yield* SqlClient.SqlClient;
  // A second tab may have finished setup or saved the first application in the meantime.
  yield* sql`INSERT INTO paperkite_setup(id,decision)
    SELECT 1,${decision} WHERE NOT EXISTS(SELECT 1 FROM paperkite_applications)
    ON CONFLICT(id) DO UPDATE SET decision=excluded.decision
      WHERE decision='skipped' AND excluded.decision='completed'`;
  return yield* readSetup();
});
