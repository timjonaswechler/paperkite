import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  CheckpointId,
  CheckpointScopeId,
  CommandId,
  ProviderThreadId,
  ThreadId,
} from "@t3tools/contracts/single-server";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as Scope from "effect/Scope";

import * as CheckpointRollbackService from "./CheckpointRollbackService.ts";
import { EventSinkV2 } from "./EventSink.ts";
import { ProjectionStoreV2 } from "./ProjectionStore.ts";
import { ProviderSessionManagerV2 } from "./ProviderSessionManager.ts";
import { RuntimePolicyV2 } from "./RuntimePolicy.ts";
import * as ThreadCommandExecutor from "./ThreadCommandExecutor.ts";

it.effect.each([
  { name: "project and two repositories", projectIsRepository: true },
  { name: "symlinked worktrees directory", projectIsRepository: true, symlinkedWorktrees: true },
  { name: "linked project folder", projectIsRepository: false },
  { name: "lost repository baseline", projectIsRepository: false, runSnapshot: "ready" },
  {
    name: "lost baseline and failed run snapshot",
    projectIsRepository: false,
    runSnapshot: "error",
  },
  {
    name: "linked project without repository snapshots",
    projectIsRepository: false,
    noChanges: true,
  },
  { name: "missing project snapshot", projectIsRepository: true, missingProjectSnapshot: true },
  { name: "last repository index lock", projectIsRepository: true, locked: true },
  { name: "removed repository project storage", projectIsRepository: true, removed: true },
  { name: "removed linked project storage", projectIsRepository: false, removed: true },
])("rejects file restore before touching $name", (layout) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const parent = yield* fs.realPath(
      yield* fs.makeTempDirectoryScoped({ prefix: "t3-file-restore-denial-" }),
    );
    const realRoot = path.join(parent, "real", "task");
    const taskRoot = layout.symlinkedWorktrees ? path.join(parent, "linked", "task") : realRoot;
    yield* fs.makeDirectory(path.join(realRoot, "shop", "api"), { recursive: true });
    yield* fs.makeDirectory(path.join(realRoot, "web"));
    if (layout.symlinkedWorktrees) {
      yield* fs.symlink(path.join(parent, "real"), path.join(parent, "linked"));
    }
    const folders = {
      shop: path.join(taskRoot, "shop"),
      api: path.join(taskRoot, "shop", "api"),
      web: path.join(taskRoot, "web"),
    };
    // Inert historical markers suffice: denial may not hydrate state or acquire Git/snapshot services.
    const historyFile = path.join(parent, "history.json");
    const files: Record<string, string> = {
      [historyFile]: JSON.stringify({
        ...layout,
        baselineStatus: layout.runSnapshot === undefined ? "ready" : "missing",
        snapshotState: "ready",
      }),
      [path.join(folders.shop, "AGENTS.md")]: "rules\n",
      [path.join(folders.api, "README.md")]: "start\n",
      [path.join(folders.web, "README.md")]: "start\n",
      [path.join(folders.api, ".git", "refs", "t3", "checkpoint")]: "historical-api-ref\n",
      [path.join(folders.web, ".git", "refs", "t3", "checkpoint")]: "historical-web-ref\n",
      [path.join(parent, "unrelated", "keep.txt")]: "unrelated work\n",
    };
    if (layout.projectIsRepository) {
      files[path.join(folders.shop, "README.md")] = "start\n";
      files[path.join(folders.shop, ".git", "refs", "t3", "checkpoint")] = "historical-shop-ref\n";
    }
    if (layout.noChanges) {
      delete files[path.join(folders.api, ".git", "refs", "t3", "checkpoint")];
      delete files[path.join(folders.web, ".git", "refs", "t3", "checkpoint")];
    } else {
      files[path.join(folders.api, "a.txt")] = "2";
      if (!layout.missingProjectSnapshot) {
        files[path.join(folders.web, "a.txt")] = layout.locked || layout.removed ? "2" : "3";
        if (layout.projectIsRepository && !layout.removed) {
          files[path.join(folders.shop, "a.txt")] = "2";
          if (!layout.locked) {
            files[path.join(folders.shop, "new.txt")] = "3";
            files[path.join(folders.api, "new.txt")] = "3";
          }
        }
      }
    }
    if (layout.locked) files[path.join(folders.web, ".git", "index.lock")] = "";
    for (const [file, contents] of Object.entries(files)) {
      yield* fs.makeDirectory(path.dirname(file), { recursive: true });
      yield* fs.writeFileString(file, contents);
    }
    if (layout.removed) yield* fs.remove(realRoot, { recursive: true });
    const readFiles = Effect.forEach(Object.keys(files), (file) =>
      fs.readFileString(file).pipe(
        Effect.catchIf(
          (error) => error.reason._tag === "NotFound",
          () => Effect.succeed(null),
        ),
      ),
    );
    const before = yield* readFiles;
    const rootExisted = yield* fs.exists(taskRoot);
    const calls: string[] = [];
    const target = {
      threadId: ThreadId.make("thread:task-folder-rewind"),
      providerThreadId: ProviderThreadId.make("provider-thread:task-folder-rewind"),
      checkpointId: CheckpointId.make("checkpoint:task-folder-rewind:1"),
      scopeId: CheckpointScopeId.make("scope:task-folder-rewind"),
      ...(layout.runSnapshot === undefined
        ? {}
        : { requestId: CommandId.make("command:rewind:unrestored") }),
    };
    const dependencies = Layer.mergeAll(
      Layer.mock(ProjectionStoreV2)({
        getCheckpointRollbackContext: () =>
          Effect.sync(() => {
            calls.push("projection");
          }).pipe(Effect.andThen(Effect.die("File restore must not hydrate rollback state"))),
      }),
      Layer.mock(EventSinkV2)({
        write: () =>
          Effect.sync(() => {
            calls.push("event-write");
            return [];
          }),
      }),
      Layer.mock(ProviderSessionManagerV2)({
        open: () => Effect.die("File restore must not open a provider"),
      }),
      Layer.mock(RuntimePolicyV2)({}),
      Layer.mock(ThreadCommandExecutor.ThreadCommandExecutor)({}),
      Layer.succeed(IdAllocator.IdAllocatorV2, {
        get allocate(): never {
          calls.push("allocate");
          throw new Error("File restore must not allocate IDs");
        },
        get derive(): never {
          calls.push("derive");
          throw new Error("File restore must not derive IDs");
        },
      }),
    );
    const acquisitions: string[] = [];
    const resourceKeys = new Set([
      FileSystem.FileSystem.key,
      "t3/orchestration-v2/CheckpointService/CheckpointServiceV2",
      "t3/checkpointing/CheckpointStore",
      "t3/workspace/TaskFolders",
      "t3/vcs/VcsDriverRegistry",
      "t3/vcs/VcsProcess",
    ]);
    class ObservedServices extends Map<string, unknown> {
      override get(key: string) {
        if (resourceKeys.has(key)) {
          acquisitions.push(key);
          throw new Error(`File restore resource acquisition: ${key}`);
        }
        return super.get(key);
      }
    }
    const context = yield* Layer.build(dependencies);
    const guarded = Context.makeUnsafe<Layer.Success<typeof dependencies> | Scope.Scope>(
      new ObservedServices(Context.merge(yield* Effect.context<Scope.Scope>(), context).mapUnsafe),
    );
    const snapshotStates = layout.missingProjectSnapshot
      ? ["ref-gone", "status-missing"]
      : ["ready"];
    for (const snapshotState of snapshotStates) {
      if (snapshotState === "ref-gone") {
        yield* fs.remove(path.join(folders.shop, ".git", "refs", "t3", "checkpoint"));
      }
      if (snapshotState === "status-missing") {
        yield* fs.writeFileString(historyFile, JSON.stringify({ ...layout, snapshotState }));
      }
      const unchanged = yield* readFiles;
      for (const input of [target, { ...target, restoreFiles: true }]) {
        const exit = yield* Effect.gen(function* () {
          const built = yield* Layer.build(CheckpointRollbackService.layer);
          const service = Context.getUnsafe(
            built,
            CheckpointRollbackService.CheckpointRollbackServiceV2,
          );
          yield* service.execute(input);
        }).pipe(
          Effect.updateContext((_live: Context.Context<Scope.Scope>) => guarded),
          Effect.exit,
        );
        assert.deepEqual(acquisitions, [], "rollback must not acquire file restore resources");
        assert.deepEqual(calls, [], "file restore must fail before projection/provider/writes");
        if (Exit.isSuccess(exit)) assert.fail("File restore must be rejected");
        const error = yield* Effect.failCause(exit.cause).pipe(Effect.flip);
        assert.instanceOf(error, CheckpointRollbackService.CheckpointRollbackExecutionError);
        assert.equal(error.reason, "file-restore-unavailable");
        assert.equal(error.threadId, target.threadId);
        assert.equal(error.providerThreadId, target.providerThreadId);
        assert.equal(error.checkpointId, target.checkpointId);
        assert.deepEqual(yield* readFiles, unchanged);
        assert.equal(yield* fs.exists(taskRoot), rootExisted);
      }
    }
    if (!layout.missingProjectSnapshot) assert.deepEqual(yield* readFiles, before);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
