import { applicationPrompt } from "@paperkite/core/ApplicationPrompts";
import {
  ApplicationInput,
  type ApplicationSave,
  type ApplicationSaveIssue,
} from "@t3tools/contracts/single-server/applications";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

export const createApplications = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE paperkite_applications (
    id TEXT PRIMARY KEY, revision INTEGER NOT NULL, company TEXT NOT NULL,
    position TEXT NOT NULL, status TEXT NOT NULL, deadline TEXT NOT NULL,
    contact TEXT NOT NULL, posting TEXT NOT NULL, notes TEXT NOT NULL
  )`;
});

export const createPostingAnalyses = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE paperkite_posting_analyses (
    id TEXT PRIMARY KEY, version INTEGER NOT NULL, url TEXT NOT NULL UNIQUE,
    host TEXT NOT NULL, state TEXT NOT NULL, startedAt TEXT,
    draft TEXT NOT NULL, proposal TEXT
  )`;
});

export const createApplicationReceipts = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Only the choices absent from the application row. Never copy the posting or personal notes.
  yield* sql`CREATE TABLE paperkite_application_receipts (
    applicationId TEXT PRIMARY KEY REFERENCES paperkite_applications(id) ON DELETE CASCADE,
    analysisVersion INTEGER, explicitTemplates INTEGER NOT NULL, cv TEXT, cover TEXT
  )`;
});

export const listApplications = Effect.fn("Applications.list")(function* () {
  const sql = yield* SqlClient.SqlClient;
  return yield* sql<ApplicationInput>`SELECT * FROM paperkite_applications ORDER BY rowid DESC`;
});

export const saveApplication = Effect.fn("Applications.save")(function* (input: ApplicationSave) {
  const sql = yield* SqlClient.SqlClient;
  const { id, revision, templates, analysisVersion, ...fields } = input;
  if (analysisVersion !== undefined && !templates) return "analysis" as const;
  if (templates) {
    if (revision !== 0) return "conflict" as const;
    return yield* sql.withTransaction(
      Effect.gen(function* () {
        if (analysisVersion !== undefined) {
          const [job] = yield* sql`SELECT 1 FROM paperkite_posting_analyses
            WHERE id=${id} AND version=${analysisVersion} AND state NOT IN ('running','queued')`;
          if (!job) return "analysis" as const;
        }
        // Only released versions of the correct kind can be chosen. Validate both before creating anything.
        for (const kind of ["cv", "cover"] as const) {
          const templateId = templates[kind];
          if (
            templateId &&
            !(yield* sql`SELECT 1 FROM paperkite_templates WHERE id=${templateId} AND kind=${kind}`)
              .length
          )
            return "templates" as const;
        }
        const [row] =
          yield* sql<ApplicationInput>`INSERT INTO paperkite_applications ${sql.insert({ ...fields, id, revision: 1 })} ON CONFLICT(id) DO NOTHING RETURNING *`;
        if (!row) return "conflict" as const;
        // The insert trigger supplies defaults for clients without a selection. Explicit null opts out.
        yield* sql`DELETE FROM paperkite_application_templates WHERE applicationId=${id}`;
        for (const kind of ["cv", "cover"] as const) {
          const templateId = templates[kind];
          if (templateId)
            yield* sql`INSERT INTO paperkite_application_templates (applicationId,kind,templateId) VALUES (${id},${kind},${templateId})`;
        }
        if (analysisVersion !== undefined)
          yield* sql`DELETE FROM paperkite_posting_analyses WHERE id=${id}`;
        return row;
      }),
    );
  }
  // A stale browser must not overwrite edits made in another tab.
  const rows =
    revision === 0
      ? yield* sql<ApplicationInput>`INSERT INTO paperkite_applications ${sql.insert({ ...fields, id, revision: 1 })}
        ON CONFLICT(id) DO NOTHING RETURNING *`
      : yield* sql<ApplicationInput>`UPDATE paperkite_applications SET ${sql.update({ ...fields, revision: revision + 1 })}
        WHERE id = ${id} AND revision = ${revision} RETURNING *`;
  return rows[0] ?? ("conflict" as const);
});

const sameApplication = Schema.toEquivalence(ApplicationInput);

// Run inside the same transaction as the first insert and the decision to draft a letter.
// The original analysis may already have been consumed. Never run it or the insert again.
export const createOrConfirmApplication = Effect.fn("Applications.createOrConfirm")(function* (
  request: ApplicationSave,
) {
  const sql = yield* SqlClient.SqlClient;
  const { id, analysisVersion, templates } = request;
  // A missing selection uses defaults. Two explicit nulls opt out of both defaults.
  const choices = {
    analysisVersion: analysisVersion ?? null,
    explicitTemplates: templates ? 1 : 0,
    cv: templates?.cv ?? null,
    cover: templates?.cover ?? null,
  };
  const [existing] =
    yield* sql<ApplicationInput>`SELECT * FROM paperkite_applications WHERE id=${id}`;
  if (existing) {
    const [receipt] = yield* sql`SELECT 1 FROM paperkite_application_receipts
      WHERE applicationId=${id} AND analysisVersion IS ${choices.analysisVersion}
        AND explicitTemplates=${choices.explicitTemplates} AND cv IS ${choices.cv} AND cover IS ${choices.cover}`;
    const row: ApplicationInput | ApplicationSaveIssue =
      receipt && sameApplication(existing, { ...request, revision: 1 }) ? existing : "conflict";
    return { row, created: false };
  }
  const row = yield* saveApplication(request);
  if (typeof row === "string") return { row, created: false };
  yield* sql`INSERT INTO paperkite_application_receipts ${sql.insert({ applicationId: id, ...choices })}`;
  return { row, created: true };
});

export const readApplication = Effect.fn("Applications.read")(function* (projectId: string) {
  if (!projectId.startsWith("application-")) return null;
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<ApplicationInput>`SELECT * FROM paperkite_applications
    WHERE id = ${projectId.slice("application-".length)}`;
  return rows[0] ?? null;
});

export function applicationContext(current: ApplicationInput, previous?: ApplicationInput) {
  const prior = previous?.id === current.id ? previous : undefined;
  if (prior?.revision === current.revision) return "";
  const changed = Object.fromEntries(
    Object.entries(current).filter(
      ([key, value]) => key !== "id" && (!prior || prior[key as keyof ApplicationInput] !== value),
    ),
  );
  return applicationPrompt(JSON.stringify(changed), !!prior);
}
