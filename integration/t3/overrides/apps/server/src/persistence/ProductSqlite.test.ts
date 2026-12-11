import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";
import * as ServerConfig from "../config.ts";
import * as ProductStorage from "../paperkite/integration/ProductStorage.ts";
import * as WorkflowStore from "../workflows/WorkflowStore.ts";
import * as NativeMigrations from "./Migrations.ts";
import * as ProductMigrations from "./ProductMigrations.ts";
import * as NativeManifest from "./NativeMigrationManifest.ts";
import * as ProductSqlite from "./ProductSqlite.ts";
import * as NativeSqlite from "./Sqlite.ts";

it.effect("creates a real fresh product schema without identity DDL or legacy IO", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fs.makeTempDirectoryScoped({ prefix: "product-schema-" });
    const base = yield* ServerConfig.ServerConfig.pipe(
      Effect.provide(ServerConfig.layerTest(home, home)),
    );
    const paths = yield* ProductStorage.derivePaths(home, undefined);
    const dataBaseDir = yield* ProductStorage.baseDirectory(home);
    const previous = path.join(home, "single-server-v1", "userdata", "statev2.sqlite");
    const priorNative = path.join(home, "userdata", "statev2.sqlite");
    const legacy = path.join(paths.stateDir, "state.sqlite");
    const abandoned = path.join(paths.stateDir, ".v2-import-ABC123");
    for (const file of [previous, priorNative, legacy]) {
      yield* fs.makeDirectory(path.dirname(file), { recursive: true });
      yield* fs.writeFileString(file, "opaque old database: must not open or import");
    }
    yield* fs.makeDirectory(abandoned);
    yield* fs.writeFileString(path.join(abandoned, "keep"), "not an owned import job");
    const touched: string[] = [];
    const forbidden = (file: string) =>
      [previous, priorNative, legacy, abandoned].some(
        (old) => file === old || file.startsWith(old + path.sep),
      );
    const watched = FileSystem.FileSystem.of({
      ...fs,
      exists: (file) =>
        Effect.sync(() => {
          if (forbidden(file)) touched.push(file);
        }).pipe(Effect.andThen(fs.exists(file))),
      readFile: (file) =>
        Effect.sync(() => {
          if (forbidden(file)) touched.push(file);
        }).pipe(Effect.andThen(fs.readFile(file))),
      readFileString: (file, encoding) =>
        Effect.sync(() => {
          if (forbidden(file)) touched.push(file);
        }).pipe(Effect.andThen(fs.readFileString(file, encoding))),
      readDirectory: (directory) =>
        Effect.sync(() => {
          touched.push(directory);
        }).pipe(Effect.andThen(fs.readDirectory(directory))),
      remove: (file, options) =>
        Effect.sync(() => {
          touched.push(file);
        }).pipe(Effect.andThen(fs.remove(file, options))),
    });
    yield* Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const columns = yield* sql<{ readonly table_name: string; readonly column_name: string }>`
        SELECT schema.name AS table_name, column.name AS column_name
        FROM sqlite_schema AS schema, pragma_table_info(schema.name) AS column
        WHERE schema.type = 'table'
      `;
      expect(columns.filter((column) => column.column_name === "environment_id")).toEqual([]);
      const retired = yield* sql<{ readonly name: string }>`
        SELECT name FROM sqlite_schema WHERE name = 'peer_environment_links'
          OR name = 'orchestration_v2_projection_turn_items_waiting_link_idx'
      `;
      expect(retired).toEqual([]);
      const ledger = yield* sql<{ readonly migration_id: number; readonly name: string }>`
        SELECT migration_id, name FROM effect_sql_migrations ORDER BY migration_id
      `;
      expect(ledger.filter((row) => [70, 71, 72].includes(row.migration_id))).toEqual([]);
      expect(ledger.map((row) => [row.migration_id, row.name])).toEqual(
        ProductMigrations.migrationManifest,
      );
      const store = yield* WorkflowStore.WorkflowStore;
      yield* store.runStarted({
        runId: "local-run",
        workflow: "fixture",
        version: 1,
        engineTag: "fixture:1",
        idempotencyKey: "local-key",
        input: {},
      });
      expect(yield* store.stepStarted("local-run", "agent", "agent")).toBe(1);
      yield* store.stepThread("local-run", "agent", "local-thread", "local-turn");
      expect(yield* store.runningThreads("local-run")).toEqual([
        { threadId: "local-thread", turnId: "local-turn" },
      ]);
      yield* store.stepEnded("local-run", "agent", "completed", null);
    }).pipe(
      Effect.provide(WorkflowStore.layer.pipe(Layer.provideMerge(ProductSqlite.layerConfig))),
      Effect.provideService(ServerConfig.ServerConfig, { ...base, baseDir: dataBaseDir, ...paths }),
      Effect.provideService(FileSystem.FileSystem, watched),
      Effect.scoped,
    );
    expect(touched).toEqual([]);
    for (const file of [previous, priorNative, legacy])
      expect(yield* fs.readFileString(file)).toBe("opaque old database: must not open or import");
    expect(yield* fs.readFileString(path.join(abandoned, "keep"))).toBe("not an owned import job");
  }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
);

it.effect("keeps the real Native default catalog and its SDK schema unchanged", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    expect(NativeMigrations.migrationManifest).toEqual(NativeManifest.migrationManifest);
    expect(NativeMigrations.migrationManifest).toHaveLength(111);
    const peerColumns = yield* sql<{
      readonly name: string;
    }>`PRAGMA table_info(peer_environment_links)`;
    expect(peerColumns.map((row) => row.name)).toContain("environment_id");
    expect(peerColumns.map((row) => row.name)).toContain("fenced");
    const stepColumns = yield* sql<{ readonly name: string }>`PRAGMA table_info(workflow_steps)`;
    expect(stepColumns.map((row) => row.name)).toContain("environment_id");
  }).pipe(Effect.provide(NativeSqlite.layerMemory)),
);
