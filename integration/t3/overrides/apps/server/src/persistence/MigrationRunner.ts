import * as Migrator from "effect/sql/Migrator";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import {
  DATABASE_MIGRATION_PROGRESS_MESSAGE,
  DATABASE_MIGRATIONS_FINISHED_MESSAGE,
  DATABASE_MIGRATIONS_STARTED_MESSAGE,
} from "@t3tools/shared/databaseMigrationLog";
import { skippedV2Migrations as skipped } from "./MigrationHistory.ts";
import type * as SqlError from "effect/sql/SqlError";

export type MigrationEntry<E> = readonly [
  id: number,
  name: string,
  migration: Effect.Effect<void, E, SqlClient.SqlClient>,
];

export interface RunMigrationsOptions {
  readonly toMigrationInclusive?: number | undefined;
}

export const createMigrationRunner = <E>(
  migrationEntries: ReadonlyArray<MigrationEntry<E>>,
  options: {
    readonly reconcile?: () => Effect.Effect<
      ReadonlyArray<readonly [number, string]>,
      Migrator.MigrationError | SqlError.SqlError,
      SqlClient.SqlClient
    >;
  } = {},
) => {
  const migrationManifest = migrationEntries.map(([id, name]) => [id, name] as const);

  const makeMigrationLoader = (throughId?: number) =>
    Migrator.fromRecord(
      Object.fromEntries(
        migrationEntries
          .filter(([id]) => throughId === undefined || id <= throughId)
          .map(([id, name, migration]) => [`${id}_${name}`, migration]),
      ),
    );

  const FIRST_V2_MIGRATION_ID = 55;

  const skippedV2Migrations = (
    recorded: ReadonlyArray<{ readonly id: number; readonly name: string }>,
    throughId?: number,
  ) => skipped(migrationManifest, recorded, throughId);

  // Migrators skip ids up to the highest recorded; reject collisions that would skip V2 schema.
  const assertV2MigrationsCanRun = Effect.fn("assertV2MigrationsCanRun")(function* (
    throughId?: number,
  ) {
    const sql = yield* SqlClient.SqlClient;
    const tables = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
    if (tables.length === 0) return;
    const recorded = yield* sql<{
      readonly migration_id: number;
      readonly name: string;
    }>`SELECT migration_id, name FROM effect_sql_migrations`;
    const skipped = skippedV2Migrations(
      recorded.map((row) => ({ id: row.migration_id, name: row.name })),
      throughId,
    );
    const latestRecordedId = Math.max(0, ...recorded.map((row) => row.migration_id));
    if (skipped.length === 0) return;
    return yield* new Migrator.MigrationError({
      kind: "BadState",
      message: `This database's migration history would skip required schema migrations: ${skipped.join(", ")}. The migrator skips every id up to the highest recorded id (${latestRecordedId}), regardless of name. It was probably written by a different build. Start the build that wrote it, or report this migration history so an upgrade path can be added.`,
    });
  });

  const latestMigrationId = Math.max(...migrationEntries.map(([id]) => id));

  // Mirrors the Migrator, which runs only ids above the highest recorded, plus the V2-preview reconciliation.
  const hasPendingMigrations = Effect.fn("hasPendingMigrations")(function* () {
    const sql = yield* SqlClient.SqlClient;
    const tables = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
    if (tables.length === 0) return true;
    const rows = yield* sql<{ readonly latestId: number | null; readonly previewRows: number }>`
    SELECT
      MAX(migration_id) AS latestId,
      SUM(name = 'OrchestrationV2' AND migration_id IN (53, 54)) AS previewRows
    FROM effect_sql_migrations
  `;
    const row = rows[0];
    return (row?.latestId ?? 0) < latestMigrationId || (row?.previewRows ?? 0) > 0;
  });

  const run = Migrator.make({});

  const runMigrations = Effect.fn("runMigrations")(function* ({
    toMigrationInclusive,
  }: RunMigrationsOptions = {}) {
    // The desktop waits past its readiness budget until the finished line follows this one.
    const hasPending = yield* hasPendingMigrations();
    if (hasPending) yield* Effect.log(DATABASE_MIGRATIONS_STARTED_MESSAGE);
    const includesV2 =
      toMigrationInclusive === undefined || toMigrationInclusive >= FIRST_V2_MIGRATION_ID;
    // The reconcile takes the write lock; CLI startup must not contend with the server for a no-op.
    const previewMigrations =
      includesV2 && hasPending && options.reconcile !== undefined ? yield* options.reconcile() : [];
    if (includesV2) {
      yield* assertV2MigrationsCanRun(toMigrationInclusive);
    }
    const sql = yield* SqlClient.SqlClient;
    const ledger = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
    const [latest] =
      ledger.length === 0
        ? []
        : yield* sql<{
            readonly id: number | null;
          }>`SELECT MAX(migration_id) AS id FROM effect_sql_migrations`;
    const latestRecordedId = latest?.id ?? 0;
    const pending = migrationEntries.filter(
      ([id]) =>
        id > latestRecordedId && (toMigrationInclusive === undefined || id <= toMigrationInclusive),
    );
    // One transaction per migration: an index build on a large database can take minutes, and a
    // restart then resumes after the last finished migration instead of rolling all of them back.
    const executedMigrations: Array<readonly [id: number, name: string]> = [...previewMigrations];
    for (const [index, [id, name]] of pending.entries()) {
      if (latestRecordedId > 0) {
        yield* Effect.log(DATABASE_MIGRATION_PROGRESS_MESSAGE).pipe(
          Effect.annotateLogs({
            migration: `${id}_${name}`,
            progress: `${index + 1} of ${pending.length}`,
          }),
        );
      }
      executedMigrations.push(...(yield* run({ loader: makeMigrationLoader(id) })));
    }
    const migrations = executedMigrations.map(([id, name]) => `${id}_${name}`);
    yield* migrations.length === 0
      ? Effect.logDebug("Database schema is current")
      : Effect.log(DATABASE_MIGRATIONS_FINISHED_MESSAGE).pipe(Effect.annotateLogs({ migrations }));

    const recorded = yield* sql<{
      readonly migration_id: number;
      readonly name: string;
    }>`SELECT migration_id, name FROM effect_sql_migrations`;
    const manifestNames = new Map<number, string>(migrationEntries.map(([id, name]) => [id, name]));
    const divergent = recorded.flatMap((row) => {
      const expected = manifestNames.get(row.migration_id);
      if (expected === undefined) {
        return [`${row.migration_id}:${row.name} (unknown to this build)`];
      }
      return expected === row.name
        ? []
        : [`${row.migration_id}:${row.name} (this build: ${expected})`];
    });
    if (divergent.length > 0) {
      yield* Effect.logWarning(
        "Database migration history diverges from this build; recorded migration ids are skipped, not reconciled by name.",
      ).pipe(Effect.annotateLogs({ divergent }));
    }
    return executedMigrations;
  });

  return { migrationManifest, skippedV2Migrations, hasPendingMigrations, runMigrations };
};
