import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  CheckpointId,
  CheckpointScopeId,
  ProjectId,
  ProviderInstanceId,
  ProviderSessionId,
  ProviderThreadId,
  ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as Scope from "effect/Scope";
import * as CheckpointRollbackService from "./CheckpointRollbackService.ts";
import { isCheckpointRestoreIsolated } from "./CheckpointRestoreSafety.ts";
import * as ThreadCommandExecutor from "./ThreadCommandExecutor.ts";
import { EventSinkV2 } from "./EventSink.ts";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import { ProjectionStoreV2, type ProjectionCheckpointRollbackContext } from "./ProjectionStore.ts";
import { ProviderSessionManagerV2 } from "./ProviderSessionManager.ts";
import { RuntimePolicyV2 } from "./RuntimePolicy.ts";

it.effect.each([
  "nested",
  "ancestor",
  "provider",
  "sibling",
  "shared-provider",
  "conversation",
] as const)("preserves overlapping workspace files, owner=%s", (owner) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const parent = yield* fs.makeTempDirectoryScoped({ prefix: "t3-v2-restore-" });
    const cwd = path.join(parent, "worktree");
    const nested = path.join(cwd, "nested");
    const sibling = path.join(parent, "worktree2");
    yield* fs.makeDirectory(nested, { recursive: true });
    yield* fs.makeDirectory(sibling);
    const otherFile = path.join(nested, "other-thread.txt");
    yield* fs.writeFileString(otherFile, "other thread's uncommitted work");
    const threadId = ThreadId.make("restore-current");
    const otherId = ThreadId.make("restore-other");
    const projectId = ProjectId.make("restore-project");
    const providerThreadId = ProviderThreadId.make("restore-provider");
    const providerSessionId = ProviderSessionId.make("restore-session");
    const instanceId = ProviderInstanceId.make("restore-instance");
    const checkpointId = CheckpointId.make("restore-checkpoint");
    const scopeId = CheckpointScopeId.make("restore-scope");
    const calls: string[] = [];
    const providerThread = {
      id: providerThreadId,
      providerSessionId,
      providerInstanceId: instanceId,
    };
    const otherThread = {
      id: otherId,
      projectId,
      deletedAt: null,
      lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: otherId },
      worktreePath:
        owner === "ancestor" || owner === "conversation"
          ? parent
          : owner === "nested"
            ? nested
            : sibling,
    };
    const projection = {
      thread: {
        id: threadId,
        projectId,
        worktreePath: cwd,
        activeProviderThreadId: providerThreadId,
        modelSelection: { instanceId, model: "test" },
        deletedAt: null,
      },
      providerThread,
      providerSession: undefined,
      providerTurns: [],
      rootNodes: [],
      targetAttempt: undefined,
      rolledBackAttemptIds: [],
      staleCheckpoints: [],
      checkpoint: { id: checkpointId, scopeId, status: "ready", appRunOrdinal: null },
      scope: { id: scopeId, cwd },
      runsToRollback: [{ id: "later-run", ordinal: 1, status: "completed", rootNodeId: null }],
    } as unknown as ProjectionCheckpointRollbackContext;
    const accesses: string[] = [];
    const layerTest = Layer.mergeAll(
      ThreadCommandExecutor.layer,
      IdAllocator.layer,
      Layer.mock(ProjectionStoreV2)({
        getCheckpointRollbackContext: () =>
          Effect.sync(() => {
            accesses.push("rollback-context");
            return projection;
          }),
        getShellSnapshot: () =>
          Effect.sync(() => {
            accesses.push("shell");
            return {
              schemaVersion: 1,
              snapshotSequence: 0,
              threads: [otherThread] as never,
              archivedThreads: [],
            };
          }),
        getThreadProviderContext: () =>
          Effect.sync(() => {
            accesses.push("provider-context");
            return {
              thread: otherThread as never,
              providerThreads: [],
              providerSessions:
                owner === "provider" || owner === "shared-provider"
                  ? ([
                      {
                        cwd: owner === "shared-provider" ? cwd : nested,
                        status: "running",
                        capabilities: {
                          sessions: {
                            supportsMultipleProviderThreadsPerSession: owner === "shared-provider",
                          },
                        },
                      },
                    ] as never)
                  : [],
            };
          }),
      }),
      Layer.mock(EventSinkV2)({
        write: () =>
          Effect.sync(() => {
            accesses.push("event-write");
            return [];
          }),
      }),
      Layer.mock(ProviderSessionManagerV2)({
        open: () =>
          Effect.sync(() => {
            accesses.push("provider-open");
            return {
              rollbackThread: () =>
                Effect.sync(() => {
                  calls.push("provider");
                  return { providerThread };
                }),
            } as never;
          }),
      }),
      Layer.mock(RuntimePolicyV2)({
        resolve: () =>
          Effect.sync(() => {
            accesses.push("policy");
            return {} as never;
          }),
      }),
    );
    // Observe real service-key lookup during construction and execution, not imports.
    const resourceKeys = new Set([
      FileSystem.FileSystem.key,
      "t3/orchestration-v2/CheckpointService/CheckpointServiceV2",
      "t3/checkpointing/CheckpointStore",
      "t3/workspace/TaskFolders",
      "t3/vcs/VcsDriverRegistry",
      "t3/vcs/VcsProcess",
    ]);
    const acquisitions: string[] = [];
    class ObservedServices extends Map<string, unknown> {
      override get(key: string) {
        if (resourceKeys.has(key)) {
          acquisitions.push(key);
          throw new Error(`File restore resource acquisition: ${key}`);
        }
        return super.get(key);
      }
    }
    const dependencies = yield* Layer.build(layerTest);
    const guarded = Context.makeUnsafe<Layer.Success<typeof layerTest> | Scope.Scope>(
      new ObservedServices(
        Context.merge(yield* Effect.context<Scope.Scope>(), dependencies).mapUnsafe,
      ),
    );
    const restoreFiles = owner !== "conversation";
    const exit = yield* Effect.gen(function* () {
      const context = yield* Layer.build(CheckpointRollbackService.layer);
      const service = Context.getUnsafe(
        context,
        CheckpointRollbackService.CheckpointRollbackServiceV2,
      );
      yield* service.execute({ threadId, providerThreadId, checkpointId, scopeId, restoreFiles });
    }).pipe(
      Effect.updateContext((_live: Context.Context<Scope.Scope>) => guarded),
      Effect.exit,
    );
    assert.deepEqual(acquisitions, [], "rollback must not acquire file restore resources");
    if (restoreFiles) {
      assert.deepEqual(accesses, [], "file restore must fail before projection/provider/writes");
      if (Exit.isSuccess(exit)) assert.fail("File restore must be rejected");
      const error = yield* Effect.failCause(exit.cause).pipe(Effect.flip);
      assert.instanceOf(error, CheckpointRollbackService.CheckpointRollbackExecutionError);
      assert.equal(error.reason, "file-restore-unavailable");
      assert.equal(error.threadId, threadId);
      assert.equal(error.providerThreadId, providerThreadId);
      assert.equal(error.checkpointId, checkpointId);
      assert.deepEqual(calls, []);
      assert.equal(yield* fs.readFileString(otherFile), "other thread's uncommitted work");
    } else {
      assert.isTrue(Exit.isSuccess(exit));
      assert.deepEqual(accesses, ["rollback-context", "policy", "provider-open", "event-write"]);
      assert.deepEqual(calls, ["provider"]);
      assert.isTrue(yield* fs.exists(otherFile));
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("lets rollback recreate a worktree storage cleanup removed", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const parent = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-v2-restore-removed-" });
    const worktreePath = path.join(parent, "worktree");
    const isolated = yield* isCheckpointRestoreIsolated(
      { id: ThreadId.make("restore-removed"), worktreePath },
      { cwd: worktreePath },
      null,
      {
        fileSystem,
        path,
        projections: {
          getShellSnapshot: () => Effect.succeed({ threads: [], archivedThreads: [] }),
        } as never,
        projects: {} as never,
      },
    );
    assert.isTrue(isolated);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("counts a task folder's repository worktrees as part of what a restore changes", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const parent = yield* fileSystem.realPath(
      yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-v2-restore-task-folder-" }),
    );
    // The worktrees directory is reached through a symlink; the other thread holds the real path.
    const real = path.join(parent, "real", "task");
    const named = path.join(parent, "linked", "task");
    yield* fileSystem.makeDirectory(path.join(real, "shop"), { recursive: true });
    yield* fileSystem.makeDirectory(path.join(real, "web"));
    yield* fileSystem.symlink(path.join(parent, "real"), path.join(parent, "linked"));
    const worktreePath = path.join(named, "shop");
    const other = {
      id: ThreadId.make("restore-task-folder-other"),
      projectId: ProjectId.make("restore-project"),
      deletedAt: null,
      worktreePath: path.join(real, "web"),
      activeRunId: null,
      lineage: {},
    };
    const isolated = (repositories: ReadonlyArray<string>) =>
      isCheckpointRestoreIsolated(
        { id: ThreadId.make("restore-task-folder"), worktreePath },
        { cwd: path.join(real, "shop") },
        {
          repositories: repositories.map((folder) => ({
            repositoryPath: "/tracked/web",
            worktreePath: folder,
            name: "web",
          })),
        },
        {
          fileSystem,
          path,
          projections: {
            getShellSnapshot: () => Effect.succeed({ threads: [other], archivedThreads: [] }),
            getCheckpointContext: () => Effect.succeed({ checkpointScopes: [] }),
            getThreadProviderContext: () => Effect.succeed({ providerSessions: [] }),
          } as never,
          projects: {} as never,
        },
      );

    assert.isTrue(yield* isolated([]));
    assert.isFalse(yield* isolated([path.join(named, "web")]));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { sideChat: "answering questions", running: false, toolItems: 0, isolated: true },
  { sideChat: "running", running: true, toolItems: 0, isolated: false },
  { sideChat: "after running tools", running: false, toolItems: 1, isolated: false },
] as const)(
  "a side chat $sideChat shares the parent's worktree: $isolated",
  ({ running, toolItems, isolated }) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const worktreePath = yield* fileSystem.makeTempDirectoryScoped({
        prefix: "t3-v2-restore-side-chat-",
      });
      const parentId = ThreadId.make("restore-side-chat-parent");
      const sideChat = {
        id: ThreadId.make("restore-side-chat"),
        projectId: ProjectId.make("restore-project"),
        deletedAt: null,
        worktreePath,
        activeRunId: running ? "side-chat-run" : null,
        lineage: {
          parentThreadId: parentId,
          relationshipToParent: "fork",
          rootThreadId: parentId,
          sideChat: true,
        },
      };
      const result = yield* isCheckpointRestoreIsolated(
        { id: parentId, worktreePath },
        { cwd: worktreePath },
        null,
        {
          fileSystem,
          path,
          projections: {
            getShellSnapshot: () => Effect.succeed({ threads: [sideChat], archivedThreads: [] }),
            getThreadRecords: () =>
              Effect.succeed({
                turnItems: Array.from({ length: toolItems }, () => ({ type: "command_execution" })),
              }),
            getCheckpointContext: () => Effect.succeed({ checkpointScopes: [] }),
            getThreadProviderContext: () => Effect.succeed({ providerSessions: [] }),
          } as never,
          projects: {} as never,
        },
      );
      assert.equal(result, isolated);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect.each([
  { name: "completed child", isolated: true },
  { name: "completed native child", isolated: true },
  { name: "native child with running tool", isolated: false },
  { name: "native child with provider background task", isolated: false },
  { name: "native child with parent background task", isolated: false },
  { name: "native child with another provider parent task", isolated: true },
  { name: "native child grandchild with root background task", isolated: false },
  { name: "missing task record", isolated: false },
  { name: "task belongs to another child", isolated: false },
  { name: "completed child with pending task", isolated: false },
  { name: "grandchild through fork", isolated: false },
  { name: "completed grandchild", isolated: true },
  { name: "unrelated child", isolated: false },
  { name: "running child", isolated: false },
  { name: "held queue", isolated: false },
  { name: "failed child", isolated: false },
  { name: "cyclic ancestry", isolated: false },
] as const)("parent file restore with $name: $isolated", ({ name, isolated }) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const worktreePath = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-restore-child-" });
    const parentId = ThreadId.make("restore-parent");
    const childId = ThreadId.make("restore-child");
    const ancestorId = ThreadId.make("restore-ancestor");
    const child = {
      id: childId,
      projectId: ProjectId.make("restore-project"),
      deletedAt: null,
      worktreePath,
      activeRunId: name === "running child" ? "child-run" : null,
      activityRunStatus: null,
      latestRunId: name.includes("native child") ? null : "child-run",
      creationSource: name.includes("native child") ? "provider" : "user",
      forkedFrom: { type: "node", nodeId: "child-task" },
      status: name.includes("native child")
        ? "idle"
        : name === "running child"
          ? "running"
          : name === "failed child"
            ? "failed"
            : "completed",
      pendingRuntimeRequest: null,
      pendingBackgroundTasks: [],
      lineage: {
        parentThreadId:
          name === "completed grandchild" ||
          name === "native child grandchild with root background task" ||
          name === "grandchild through fork" ||
          name === "cyclic ancestry"
            ? ancestorId
            : name === "unrelated child"
              ? ThreadId.make("another-parent")
              : parentId,
        relationshipToParent: "subagent",
        rootThreadId: parentId,
      },
    };
    const ancestor = {
      ...child,
      id: ancestorId,
      forkedFrom: { type: "node", nodeId: "ancestor-task" },
      lineage: {
        ...child.lineage,
        relationshipToParent: name === "grandchild through fork" ? "fork" : "subagent",
        parentThreadId: name === "cyclic ancestry" ? childId : parentId,
      },
    };
    const children =
      name === "completed grandchild" ||
      name === "native child grandchild with root background task" ||
      name === "grandchild through fork" ||
      name === "cyclic ancestry"
        ? [child, ancestor]
        : [child];
    const projections = {
      getShellSnapshot: () =>
        Effect.succeed({
          threads: children,
          archivedThreads: [],
        }),
      getCheckpointContext: () =>
        Effect.succeed({
          checkpointScopes: [],
          runs: name === "held queue" ? [{ status: "queued" }] : [],
        }),
      getThreadProviderContext: () => Effect.succeed({ providerSessions: [] }),
      getThreadRecords: (
        _threadId: unknown,
        _fields: readonly string[],
        filter: { subagentIds?: string[]; turnItemStatuses?: string[] } = {},
      ) =>
        Effect.succeed({
          providerThreads:
            _threadId === parentId &&
            (name.includes("parent") ||
              name === "native child grandchild with root background task") &&
            name.includes("native child")
              ? [
                  {
                    providerInstanceId:
                      name === "native child with another provider parent task"
                        ? "other-provider"
                        : "claude",
                    status: "idle",
                    pendingBackgroundTasks: [{ taskId: "background", kind: "command" }],
                  },
                ]
              : name === "native child with provider background task"
                ? [{ status: "idle", pendingBackgroundTasks: [{ taskId: "background" }] }]
                : [],
          turnItems:
            filter.turnItemStatuses !== undefined && name === "native child with running tool"
              ? [{ type: "command_execution", status: "running" }]
              : [],
          subagents:
            name === "missing task record"
              ? []
              : [
                  {
                    id: filter.subagentIds?.[0],
                    providerInstanceId: "claude",
                    nativeTaskRef: { nativeId: "native-task" },
                    childThreadId:
                      name === "task belongs to another child"
                        ? "another-child"
                        : filter.subagentIds?.[0] === "ancestor-task"
                          ? ancestorId
                          : childId,
                    origin: name.includes("native child") ? "provider_native" : "app_owned",
                    status: name === "completed child with pending task" ? "running" : "completed",
                  },
                ],
        }),
    };
    const result = yield* isCheckpointRestoreIsolated(
      { id: parentId, worktreePath },
      { cwd: worktreePath },
      null,
      { fileSystem, path, projections: projections as never, projects: {} as never },
    );
    assert.equal(result, isolated);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
