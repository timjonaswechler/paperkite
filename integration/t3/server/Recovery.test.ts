import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";
import { checkCliHome } from "./Isolation.ts";
import { preflight } from "./Recovery.ts";
import { layout } from "./RecoveryFiles.ts";

const fixture = Effect.fn("Recovery.fixture")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped());
  const home = path.join(root, "Probe #1 mit Umlaut ä");
  const target = yield* layout(home);
  const { paths, workspaces, scratch } = target;
  const application = path.join(workspaces, "application-a");
  const general = path.join(scratch, "general");
  const upload = path.join(paths.attachmentsDir, "file.txt");
  const file = path.join(application, "notes.txt");
  const output = path.join(root, "inventory.json");
  const write = NodeSqliteClient.layer({ filename: paths.dbPath });
  yield* preflight(home);
  expect(yield* fs.exists(home)).toBe(false);
  for (const dir of [paths.stateDir, paths.attachmentsDir, application, general]) {
    yield* fs.makeDirectory(dir, { recursive: true });
  }
  yield* fs.writeFileString(file, "A");
  yield* fs.writeFileString(upload, "B");
  yield* Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`CREATE TABLE paperkite_applications (id TEXT PRIMARY KEY)`;
    yield* sql`INSERT INTO paperkite_applications VALUES ('a'), ('no-project-yet')`;
    yield* sql`CREATE TABLE projection_projects (project_id TEXT, workspace_root TEXT,
      tracked_folders_json TEXT DEFAULT '[]', deleted_at TEXT)`;
    yield* sql`INSERT INTO projection_projects (project_id,workspace_root)
      VALUES ('application-a', ${application}), ('general', ${scratch})`;
    yield* sql`CREATE TABLE orchestration_v2_projection_threads (
      project_id TEXT, thread_id TEXT, payload_json TEXT, deleted_at TEXT)`;
    yield* sql`INSERT INTO orchestration_v2_projection_threads
      VALUES ('application-a', 'a', '{}', null),
      ('general', 'g', json_object('worktreePath', ${general}), null)`;
    yield* sql`CREATE TABLE orchestration_v2_projection_provider_sessions (thread_id TEXT, payload_json TEXT)`;
    yield* sql`INSERT INTO orchestration_v2_projection_provider_sessions
      VALUES ('g', json_object('cwd', ${general}))`;
    yield* sql`CREATE TABLE orchestration_v2_projection_checkpoint_scopes (thread_id TEXT, payload_json TEXT)`;
    yield* sql`INSERT INTO orchestration_v2_projection_checkpoint_scopes
      VALUES ('a', json_object('cwd', ${application}))`;
    yield* sql`PRAGMA journal_mode = WAL`;
  }).pipe(Effect.provide(write));
  return { ...target, fs, path, root, application, general, output, file, upload, write };
});

it.effect("verifies once before startup and allows ordinary edits and restarts", () =>
  Effect.gen(function* () {
    const { fs, paths, home, output, pending, receipt, file } = yield* fixture();
    const before = yield* fs.readFile(paths.dbPath);
    yield* preflight(home, output);
    const contents = yield* fs.readFileString(output);
    expect(contents).not.toContain(home);
    expect(contents).not.toContain("notes.txt");
    expect((yield* fs.stat(output)).mode & 0o077).toBe(0);
    yield* preflight(home, output).pipe(Effect.flip);
    expect(yield* fs.readFileString(output)).toBe(contents);
    yield* fs.copyFile(output, pending);
    yield* checkCliHome(home).pipe(Effect.flip);
    yield* preflight(home);
    yield* checkCliHome(home);
    expect(yield* fs.exists(pending)).toBe(false);
    expect(yield* fs.readFileString(receipt)).toBe(contents);
    expect(yield* fs.readFile(paths.dbPath)).toEqual(before);
    expect((yield* fs.readDirectory(paths.stateDir)).sort()).toEqual([
      "attachments",
      "statev2.sqlite",
    ]);
    yield* fs.writeFileString(file, "edited after restore");
    yield* preflight(home);
    expect(yield* fs.readFileString(file)).toBe("edited after restore");
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "rejects a moved home while the original is still accessible, including a stale chat override",
  () =>
    Effect.gen(function* () {
      const { fs, path, root, home, scratch, application, general, file, write } = yield* fixture();
      const moved = path.join(root, "moved");
      yield* fs.copy(home, moved);
      expect((yield* preflight(moved).pipe(Effect.flip)).reason).toContain("application");
      expect(yield* fs.readFileString(file)).toBe("A");
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`UPDATE orchestration_v2_projection_threads SET payload_json =
        json_object('worktreePath', ${path.join(moved, path.relative(home, general))}) WHERE thread_id='g'`;
      }).pipe(Effect.provide(write));
      expect((yield* preflight(home).pipe(Effect.flip)).reason).toContain("chat");
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`UPDATE orchestration_v2_projection_threads SET payload_json =
        json_object('worktreePath', ${application}) WHERE thread_id='g'`;
      }).pipe(Effect.provide(write));
      expect((yield* preflight(home).pipe(Effect.flip)).reason).toContain("chat");
      expect(yield* fs.readDirectory(scratch)).toEqual(["general"]);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "blocks changes to names, content, empty folders and upload expiry without consuming the request",
  () =>
    Effect.gen(function* () {
      const { fs, path, home, pending, receipt, output, file, upload, general } = yield* fixture();
      yield* preflight(home, output);
      yield* fs.copyFile(output, pending);
      const original = yield* fs.readFileString(output);
      const blocked = Effect.gen(function* () {
        expect((yield* preflight(home).pipe(Effect.flip)).reason).toContain("inventory mismatch");
        expect(yield* fs.readFileString(pending)).toBe(original);
        expect(yield* fs.exists(receipt)).toBe(false);
      });
      yield* fs.writeFileString(file, "B");
      yield* blocked;
      yield* fs.writeFileString(file, "A");
      const moved = path.join(general, "notes.txt");
      yield* fs.rename(file, moved);
      yield* blocked;
      yield* fs.rename(moved, file);
      yield* fs.makeDirectory(moved);
      yield* blocked;
      yield* fs.remove(moved, { recursive: true });
      yield* fs.utimes(upload, 0, 0);
      yield* blocked;
      yield* fs.remove(upload);
      yield* blocked;
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("does not follow a link at the root, in a workspace or in the recovery set", () =>
  Effect.gen(function* () {
    const { fs, path, home, root, paths, output, workspaces, application, file, upload } =
      yield* fixture();
    const outside = path.join(root, "elsewhere");
    yield* fs.rename(workspaces, outside);
    yield* fs.symlink(outside, workspaces);
    expect((yield* preflight(home).pipe(Effect.flip)).reason).toContain("Links");
    yield* fs.remove(workspaces);
    yield* fs.rename(outside, workspaces);
    yield* fs.remove(file);
    yield* fs.symlink(path.join(application, "absent"), file);
    expect((yield* preflight(home, output).pipe(Effect.flip)).reason).toContain("Links");
    yield* fs.remove(file);
    yield* fs.link(upload, file);
    expect((yield* preflight(home, output).pipe(Effect.flip)).reason).toContain("Links");
    yield* fs.remove(file);
    yield* fs.rename(paths.stateDir, outside);
    yield* fs.symlink(outside, paths.stateDir);
    expect((yield* preflight(home).pipe(Effect.flip)).reason).toContain("Links");
    expect(yield* fs.exists(output)).toBe(false);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "rejects incomplete or mixed restores, open journals, internal destinations and missing databases",
  () =>
    Effect.gen(function* () {
      const { fs, path, home, paths, pending, output } = yield* fixture();
      const inside = path.join(home, "inventory.json");
      yield* preflight(home, inside).pipe(Effect.flip);
      expect(yield* fs.exists(inside)).toBe(false);
      for (const suffix of ["-wal", "-shm", "-journal"]) {
        yield* fs.writeFileString(paths.dbPath + suffix, "sidecar");
        expect((yield* preflight(home, output).pipe(Effect.flip)).reason).toContain("sidecars");
        expect(yield* fs.readFileString(paths.dbPath + suffix)).toBe("sidecar");
        yield* fs.remove(paths.dbPath + suffix);
      }
      yield* fs.writeFileString(pending, "invalid");
      yield* preflight(home, output).pipe(Effect.flip);
      yield* fs.makeDirectory(paths.secretsDir);
      expect((yield* preflight(home).pipe(Effect.flip)).reason).toContain("Unexpected");
      yield* fs.remove(paths.secretsDir, { recursive: true });
      expect((yield* preflight(home).pipe(Effect.flip)).reason).toContain("inventory mismatch");
      yield* fs.remove(paths.dbPath);
      expect((yield* preflight(home).pipe(Effect.flip)).reason).toContain("missing");
      yield* fs.remove(pending);
      expect((yield* preflight(home).pipe(Effect.flip)).reason).toContain("without its database");
      expect(yield* fs.exists(output)).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "requires all tracked folders and saved session and checkpoint locations to agree for recovery",
  () =>
    Effect.gen(function* () {
      const { fs, path, root, home, write, general, output } = yield* fixture();
      const other = path.join(root, "user-project");
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`UPDATE projection_projects SET tracked_folders_json =
        json_array(json_object('path', ${other}, 'name', 'extra')) WHERE project_id='general'`;
      }).pipe(Effect.provide(write));
      yield* preflight(home);
      expect((yield* preflight(home, output).pipe(Effect.flip)).reason).toContain(
        "additional folder",
      );
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`UPDATE projection_projects SET tracked_folders_json='[]'`;
        yield* sql`UPDATE orchestration_v2_projection_provider_sessions SET payload_json = json_object('cwd', ${other})`;
      }).pipe(Effect.provide(write));
      expect((yield* preflight(home, output).pipe(Effect.flip)).reason).toContain("session");
      yield* Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* sql`UPDATE orchestration_v2_projection_provider_sessions SET payload_json = json_object('cwd', ${general})`;
        yield* sql`UPDATE orchestration_v2_projection_checkpoint_scopes SET payload_json = json_object('cwd', ${other})`;
      }).pipe(Effect.provide(write));
      expect((yield* preflight(home, output).pipe(Effect.flip)).reason).toContain("checkpoint");
      expect(yield* fs.exists(output)).toBe(false);
    }).pipe(Effect.provide(NodeServices.layer)),
);
