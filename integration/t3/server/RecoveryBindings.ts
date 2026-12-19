import { ProjectTrackedFolders } from "@t3tools/contracts";
import {
  applicationProject,
  isApplicationProject,
} from "@t3tools/contracts/single-server/applications";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { isWithinRoot } from "../../workspace/KnownWorkspaces.ts";
import { inspect, type Layout, refuse } from "./RecoveryFiles.ts";

const trackedFolders = Schema.decodeUnknownEffect(Schema.fromJsonString(ProjectTrackedFolders));

const bindings = Effect.fn("Recovery.bindings")(function* (target: Layout, restoring: boolean) {
  const path = yield* Path.Path;
  const sql = yield* SqlClient.SqlClient;
  if (restoring) {
    const integrity = yield* sql<{ integrity_check: string }>`PRAGMA integrity_check`;
    if (
      integrity.length !== 1 ||
      integrity[0]?.integrity_check !== "ok" ||
      (yield* sql`PRAGMA foreign_key_check`).length > 0
    ) {
      return yield* refuse("The database did not pass its integrity checks.");
    }
  }

  const applications = new Set(
    (yield* sql<{ id: string }>`SELECT id FROM paperkite_applications`).map(({ id }) =>
      applicationProject(id),
    ),
  );
  const projects = yield* sql<{ projectId: string; root: string; tracked: string }>`
    SELECT project_id AS projectId, workspace_root AS root, tracked_folders_json AS tracked
    FROM projection_projects WHERE deleted_at IS NULL`;
  const threads = yield* sql<{ threadId: string; projectId: string; folder: string | null }>`
    SELECT thread_id AS threadId, project_id AS projectId,
           json_extract(payload_json, '$.worktreePath') AS folder
    FROM orchestration_v2_projection_threads WHERE deleted_at IS NULL`;
  const roots = new Map<string, string>();
  const current = new Map<string, string>();
  const folders = new Set<string>();
  const managed = [target.workspaces, target.scratch, target.projects];
  const namespace = path.basename(target.base);

  // Only test path membership here. Never probe an old or externally supplied path on disk.
  const collect = (folder: string) => {
    if (typeof folder !== "string" || path.resolve(folder) !== folder || folder.includes("\0"))
      return false;
    if (managed.some((dir) => isWithinRoot(path, folder, dir))) {
      folders.add(folder);
      return true;
    }
    // Ordinary installations can have user-chosen projects outside Paperkite. A recovery
    // set cannot vouch for them. A relocated managed folder is unsafe even on a plain start.
    return (
      !restoring &&
      !isWithinRoot(path, folder, target.home) &&
      !folder
        .split(path.sep)
        .some(
          (part, index, parts) =>
            parts[index - 1] === namespace && (part === "scratch" || part === "projects"),
        )
    );
  };

  for (const { projectId, root, tracked } of projects) {
    const application = isApplicationProject(projectId);
    if (
      application &&
      (!applications.has(projectId) ||
        path.basename(projectId) !== projectId ||
        root !== path.join(target.workspaces, projectId))
    ) {
      return yield* refuse("An application project does not match this data home.");
    }
    if (
      !application &&
      path.dirname(root) === target.workspaces &&
      isApplicationProject(path.basename(root))
    ) {
      return yield* refuse("An application folder belongs to a different project.");
    }
    if (
      path.basename(root).startsWith("job-search-") &&
      path.basename(path.dirname(root)) === "workspaces" &&
      root !== path.join(target.workspaces, "job-search-" + projectId)
    ) {
      return yield* refuse("A job search project does not match this data home.");
    }
    if (!collect(root)) return yield* refuse("A project points outside the managed folders.");
    for (const extra of yield* trackedFolders(tracked)) {
      if (!collect(extra.path))
        return yield* refuse("An additional folder is outside the recovery set.");
    }
    roots.set(projectId, root);
  }

  for (const { threadId, projectId, folder } of threads) {
    const root = roots.get(projectId);
    if (root === undefined) return yield* refuse("A chat has no corresponding project.");
    const cwd = folder ?? root;
    if (
      !collect(cwd) ||
      (isApplicationProject(projectId) && cwd !== root) ||
      (root === target.scratch && cwd !== root && path.dirname(cwd) !== root)
    ) {
      return yield* refuse("A chat points to an unexpected working folder.");
    }
    current.set(threadId, cwd);
  }

  if (restoring) {
    // Older sessions and checkpoints may be historical. A conflict requires operator
    // review before recovery. Never rewrite those records or the event log.
    const saved = yield* sql<{ threadId: string; cwd: string | null }>`
      SELECT thread_id AS threadId, json_extract(payload_json, '$.cwd') AS cwd
      FROM orchestration_v2_projection_provider_sessions
      UNION
      SELECT thread_id AS threadId, json_extract(payload_json, '$.cwd') AS cwd
      FROM orchestration_v2_projection_checkpoint_scopes`;
    for (const { threadId, cwd } of saved) {
      if (cwd !== null && current.has(threadId) && current.get(threadId) !== cwd) {
        return yield* refuse("A session or checkpoint refers to a different working folder.");
      }
    }
  }

  const checked = new Set<string>();
  for (const folder of folders) {
    let dir = target.home;
    for (const part of path.relative(target.home, folder).split(path.sep)) {
      dir = path.join(dir, part);
      if (checked.has(dir)) continue;
      if (!(yield* inspect(dir, "Directory")))
        return yield* refuse("A managed working folder is missing.");
      checked.add(dir);
    }
  }
});

export const checkBindings = Effect.fn("Recovery.checkBindings")(function* (
  target: Layout,
  restoring: boolean,
  hasJournal: boolean,
) {
  let filename = target.paths.dbPath;
  if (!hasJournal) {
    // Even a read-only WAL connection would otherwise create -wal and -shm files.
    const url = yield* (yield* Path.Path).toFileUrl(filename);
    url.searchParams.set("mode", "ro");
    url.searchParams.set("immutable", "1");
    filename = url.href;
  }
  yield* bindings(target, restoring).pipe(
    Effect.provide(NodeSqliteClient.layer({ filename, readonly: true })),
    Effect.mapError((error) =>
      error._tag === "PaperkiteRecoveryError"
        ? error
        : refuse(
            "Cannot verify the database or its folder records. Check the server version and backup.",
          ),
    ),
  );
});
