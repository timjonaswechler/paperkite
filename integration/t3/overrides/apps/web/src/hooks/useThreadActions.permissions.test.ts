import {
  CommandId,
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2DispatchCommandError,
  RunId,
  ThreadId,
  type ThreadRef,
} from "@t3tools/contracts/single-server";
import { threadKey } from "@t3tools/client-runtime/single-server/references";
import { presentThreadShell } from "@t3tools/client-runtime/single-server/state/models";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import { AsyncResult } from "effect/reactivity";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { singleServerCommandFixture } from "../../test/singleServerCommandFixture";
import { v2Projection, v2ThreadShell } from "../../test/singleServerOrchestrationFixtures";
import { browserMiniPlayerSource, usePreviewMiniPlayerStore } from "../previewMiniPlayerStore";
import { useRightPanelStore } from "../rightPanelStore";
import type { ThreadShell } from "../types";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

const state = vi.hoisted(() => ({
  rpc: null as Awaited<ReturnType<typeof singleServerCommandFixture>> | null,
  serverConfig: { shellThreadFamilies: false },
  familyLookupFails: false,
  deny: false,
  threads: [] as ThreadShell[],
  familyThreads: [] as {
    id: ThreadId;
    lineage: { parentThreadId: ThreadId | null; sideChat?: boolean };
  }[],
  requests: [] as { action: string; threadId: ThreadId }[],
  localEffects: [] as string[],
  confirm: vi.fn<(message: string) => Promise<boolean>>(),
  toasts: [] as string[],
  afterRequest: undefined as ((action: string) => Promise<void>) | undefined,
}));

vi.mock("react", () => ({
  useCallback: (callback: unknown) => callback,
  useMemo: (factory: () => unknown) => factory(),
  useRef: (current: unknown) => ({ current }),
}));
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({
    state: { location: { href: "/" }, matches: [] },
    history: { subscribe: () => () => {} },
    navigate: async () => {},
  }),
}));
vi.mock("../state/session", () => ({ readServerScope: () => state.rpc?.connected() === true }));
vi.mock("../state/use-atom-command", async () => {
  const { runAtomCommand } = await import("@t3tools/client-runtime/single-server/state/runtime");
  return {
    useAtomCommand:
      (
        command: import("@t3tools/client-runtime/single-server/state/runtime").AtomCommand<
          unknown,
          unknown,
          unknown
        >,
      ) =>
      (input: unknown) =>
        runAtomCommand(state.rpc!.registry, command, input, { reportFailure: false }),
  };
});
vi.mock("../state/use-atom-query-runner", () => ({
  useAtomQueryRunner: () => async () =>
    state.familyLookupFails
      ? AsyncResult.failure(Cause.fail(new Error("Family lookup failed")))
      : AsyncResult.success({ threads: state.familyThreads }),
}));
vi.mock("../state/orchestration", () => ({ orchestration: { threadFamily: "threadFamily" } }));
vi.mock("../state/server", async () => {
  const { Atom } = await import("effect/reactivity");
  return { serverConfigAtom: Atom.make(() => state.serverConfig) };
});
vi.mock("../state/threads", async () => {
  const Operations = await import("../state/operations");
  const command = <I, A, E>(
    label: string,
    execute: (
      input: I,
    ) => Effect.Effect<
      A,
      E,
      | import("@t3tools/client-runtime/single-server/connection").SessionOwner
      | SecureRandom.SecureRandom
    >,
  ) => ({
    label,
    run: (_registry: unknown, input: I) =>
      state.rpc!.run(execute({ ...input, commandId: CommandId.make("fixture-command") })),
  });
  return {
    threadCommands: {
      archive: command("archive", Operations.archiveThread),
      unarchive: command("unarchive", Operations.unarchiveThread),
      delete: command("delete", Operations.deleteThread),
      settle: command("settle", Operations.settleThread),
      unsettle: command("unsettle", Operations.unsettleThread),
      pin: command("pin", Operations.pinThread),
      unpin: command("unpin", Operations.unpinThread),
      reorderPin: command("reorderPin", Operations.reorderPinnedThread),
      reorderActive: command("reorderActive", Operations.reorderActiveThread),
      snooze: command("snooze", Operations.snoozeThread),
      unsnooze: command("unsnooze", Operations.unsnoozeThread),
      stopSession: command("stopSession", Operations.stopThreadSession),
      setAutoSettle: command("setAutoSettle", Operations.setThreadAutoSettle),
      markUnread: command("markUnread", Operations.markThreadUnread),
    },
  };
});
vi.mock("../state/entities", () => ({
  readServerConfigLoaded: () => true,
  readThreadShell: (ref: ThreadRef) =>
    state.threads.find((thread) => thread.id === ref.threadId) ?? null,
  readThreadShells: () => state.threads,
  readThreadRefs: () => state.threads.map((thread) => ({ threadId: thread.id })),
  readDelegatedUnderParent: () => new Set(),
}));
vi.mock("../components/Sidebar.logic", () => ({
  getFallbackThreadIdAfterDelete: () => null,
  pinOrderKeyBetween: () => "a",
}));
vi.mock("../composerDraftStore", () => ({
  useComposerDraftStore: (select: (store: unknown) => unknown) =>
    select({
      clearDraftThread: (ref: ThreadRef) => state.localEffects.push(`clear-draft:${ref.threadId}`),
      clearProjectDraftThreadById: () => state.localEffects.push("clear-project-draft"),
    }),
}));
vi.mock("../terminalUiStateStore", () => ({
  useTerminalUiStateStore: (select: (store: unknown) => unknown) =>
    select({ clearTerminalUiState: () => state.localEffects.push("clear-terminal-ui") }),
}));
vi.mock("../uiStateStore", () => ({
  useUiStateStore: (select: (store: unknown) => unknown) =>
    select({ markThreadVisited: () => state.localEffects.push("mark-visited") }),
}));
vi.mock("../lib/archivedThreadsState", () => ({
  refreshArchivedThreads: () => state.localEffects.push("refresh-archive"),
}));
vi.mock("../lib/composerDraftUploads", () => ({
  releaseComposerDraftUploads: (ref: ThreadRef) =>
    state.localEffects.push(`release-uploads:${ref.threadId}`),
}));
vi.mock("../localApi", () => ({ readLocalApi: () => ({ dialogs: { confirm: state.confirm } }) }));
vi.mock("../threadRoutes", () => ({
  resolveThreadRouteRef: () => null,
  buildThreadRouteParams: (ref: ThreadRef) => ref,
}));
vi.mock("../components/ui/toast", () => ({
  stackedThreadToast: (toast: unknown) => toast,
  toastManager: {
    add: (toast: { title?: string }) => {
      if (toast.title) state.toasts.push(toast.title);
    },
  },
}));
vi.mock("./showThreadUndoNotice", () => ({ showThreadUndoNotice: () => {} }));
vi.mock("../lib/announce", () => ({ announce: () => {} }));
vi.mock("./useHandleNewThread", () => ({ useNewThreadHandler: () => async () => {} }));
vi.mock("./useSettings", () => ({
  useClientSettings: (select: (settings: unknown) => unknown) =>
    select({
      sidebarThreadSortOrder: "createdAt",
      confirmThreadDelete: true,
      confirmThreadUnpin: true,
    }),
}));

import { useThreadActions } from "./useThreadActions";

const target = { threadId: ThreadId.make("thread") };
const panelStateKept = { rightPanel: true, miniPlayer: true };
const panelStateCleared = { rightPanel: false, miniPlayer: false };
function seedThreadPanelState(ref: ThreadRef) {
  useRightPanelStore.getState().show(ref);
  usePreviewMiniPlayerStore.getState().open(ref, browserMiniPlayerSource("tab"));
}
function threadPanelStatePresence(ref: ThreadRef) {
  const key = threadKey(ref);
  return {
    rightPanel: key in useRightPanelStore.getState().byThreadKey,
    miniPlayer: key in usePreviewMiniPlayerStore.getState().byThreadKey,
  };
}
type ThreadActions = ReturnType<typeof useThreadActions>;
const operations = [
  {
    name: "archive",
    type: "thread.archive",
    run: (a: ThreadActions, r: ThreadRef) => a.archiveThread(r),
  },
  {
    name: "unarchive",
    type: "thread.unarchive",
    run: (a: ThreadActions, r: ThreadRef) => a.unarchiveThread(r),
  },
  {
    name: "settle",
    type: "thread.settle",
    run: (a: ThreadActions, r: ThreadRef) => a.settleThread(r),
  },
  {
    name: "unsettle",
    type: "thread.unsettle",
    run: (a: ThreadActions, r: ThreadRef) => a.unsettleThread(r),
  },
  {
    name: "snooze",
    type: "thread.snooze",
    run: (a: ThreadActions, r: ThreadRef) => a.snoozeThread(r, "2099-01-01T00:00:00Z"),
  },
  {
    name: "unsnooze",
    type: "thread.unsnooze",
    run: (a: ThreadActions, r: ThreadRef) => a.unsnoozeThread(r),
  },
  { name: "pin", type: "thread.pin", run: (a: ThreadActions, r: ThreadRef) => a.pinThread(r) },
  {
    name: "unpin",
    type: "thread.unpin",
    run: (a: ThreadActions, r: ThreadRef) => a.unpinThread(r),
  },
  {
    name: "reorderPin",
    type: "thread.pin.reorder",
    run: (a: ThreadActions, r: ThreadRef) => a.reorderPinnedThread(r, "b"),
  },
] as const;

beforeEach(async () => {
  state.serverConfig = { shellThreadFamilies: false };
  state.familyLookupFails = false;
  state.familyThreads = [];
  state.deny = false;
  state.threads = [{ ...presentThreadShell(v2ThreadShell), id: target.threadId, title: "Thread" }];
  state.requests = [];
  state.localEffects = [];
  state.confirm.mockReset().mockResolvedValue(true);
  state.toasts = [];
  state.afterRequest = undefined;
  state.rpc = await singleServerCommandFixture({
    [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: (input) =>
      Effect.gen(function* () {
        if (!("threadId" in input)) return { sequence: 1 };
        state.requests.push({ action: input.type, threadId: input.threadId });
        if (state.deny)
          return yield* new OrchestrationV2DispatchCommandError({
            commandId: input.commandId,
            commandType: input.type,
            message: "Server denied the request",
          });
        if (state.afterRequest) yield* Effect.promise(() => state.afterRequest!(input.type));
        return { sequence: 1 };
      }),
    [ORCHESTRATION_V2_WS_METHODS.getThreadProjection]: (input) =>
      Effect.gen(function* () {
        state.requests.push({ action: "stopSession", threadId: input.threadId });
        if (state.afterRequest) yield* Effect.promise(() => state.afterRequest!("stopSession"));
        return v2Projection;
      }),
  });
  useRightPanelStore.setState(useRightPanelStore.getInitialState(), true);
  usePreviewMiniPlayerStore.setState(usePreviewMiniPlayerStore.getInitialState(), true);
});
afterEach(async () => {
  await state.rpc?.[Symbol.asyncDispose]();
  state.rpc = null;
});

describe("single-server thread actions", () => {
  it.each(operations)("$name preserves a server rejection", async ({ type, run }) => {
    state.deny = true;
    const result = await run(useThreadActions(), target);
    expect(result._tag).toBe("Failure");
    expect(state.requests).toEqual([{ action: type, threadId: target.threadId }]);
    expect(state.localEffects).toEqual([]);
  });
  it.each(operations)("$name rechecks a retained callback after disconnect", async ({ run }) => {
    const actions = useThreadActions();
    await state.rpc!.disconnect();
    expect((await run(actions, target))._tag).toBe("Failure");
    expect(state.requests).toEqual([]);
    expect(state.localEffects).toEqual([]);
  });
  it.each(operations)(
    "$name works after reconnect without an environment grant",
    async ({ type, run }) => {
      await state.rpc!.disconnect();
      const actions = useThreadActions();
      await state.rpc!.connect();
      expect((await run(actions, target))._tag).toBe("Success");
      expect(state.requests).toEqual([{ action: type, threadId: target.threadId }]);
    },
  );
  it.each(["confirmAndDeleteThread", "confirmAndUnpinThread"] as const)(
    "%s does not prompt while disconnected",
    async (action) => {
      await state.rpc!.disconnect();
      await useThreadActions()[action](target);
      expect(state.confirm).not.toHaveBeenCalled();
      expect(state.requests).toEqual([]);
    },
  );
  it.each(["confirmAndDeleteThread", "confirmAndUnpinThread"] as const)(
    "%s rechecks after confirmation",
    async (action) => {
      const confirmation = deferred<boolean>();
      state.confirm.mockReturnValue(confirmation.promise);
      const result = useThreadActions()[action](target);
      expect(state.confirm).toHaveBeenCalledOnce();
      await state.rpc!.disconnect();
      confirmation.resolve(true);
      expect((await result)._tag).toBe("Failure");
      expect(state.requests).toEqual([]);
      expect(state.localEffects).toEqual([]);
    },
  );
  it("names an archived thread in its delete confirmation and preserves it on cancel", async () => {
    state.threads = [];
    state.confirm.mockResolvedValue(false);
    await useThreadActions().confirmAndDeleteThread(target, "Archived release notes");
    expect(state.confirm).toHaveBeenCalledWith(
      expect.stringContaining('Delete thread "Archived release notes"?'),
      { variant: "destructive" },
    );
    expect(state.requests).toEqual([]);
  });
  it("clears only an archived thread's own side chats after successful deletion", async () => {
    state.serverConfig.shellThreadFamilies = true;
    state.familyThreads = [
      {
        id: ThreadId.make("side-chat"),
        lineage: { parentThreadId: target.threadId, sideChat: true },
      },
      { id: ThreadId.make("fork"), lineage: { parentThreadId: target.threadId } },
      {
        id: ThreadId.make("other-side-chat"),
        lineage: { parentThreadId: ThreadId.make("other-parent"), sideChat: true },
      },
    ];
    state.threads = [];
    seedThreadPanelState(target);
    const actions = useThreadActions();
    state.deny = true;
    expect((await actions.deleteThread(target))._tag).toBe("Failure");
    expect(threadPanelStatePresence(target)).toEqual(panelStateKept);
    expect(state.localEffects).toEqual([]);
    state.deny = false;
    state.requests = [];
    expect((await actions.deleteThread(target))._tag).toBe("Success");
    expect(state.requests).toEqual([{ action: "thread.delete", threadId: target.threadId }]);
    expect(threadPanelStatePresence(target)).toEqual(panelStateCleared);
    expect(state.localEffects).toEqual([
      "release-uploads:thread",
      "clear-draft:thread",
      "release-uploads:side-chat",
      "clear-draft:side-chat",
      "refresh-archive",
      "clear-terminal-ui",
    ]);
    expect(state.localEffects).not.toContain("clear-draft:fork");
    expect(state.localEffects).not.toContain("clear-draft:other-side-chat");
    state.familyLookupFails = true;
    state.requests = [];
    state.localEffects = [];
    expect((await actions.deleteThread(target))._tag).toBe("Success");
    expect(state.requests).toEqual([{ action: "thread.delete", threadId: target.threadId }]);
    expect(state.localEffects).toContain("clear-draft:thread");
  });
  it("stops before delete and local cleanup when disconnected during session stop", async () => {
    state.threads[0] = {
      ...state.threads[0]!,
      runtime: {
        status: "idle",
        activeRunId: null,
        providerInstanceId: v2ThreadShell.providerInstanceId,
        providerName: null,
        lastError: null,
        lastErrorClass: null,
        lastErrorCode: null,
        usageLimitResetAt: null,
        updatedAt: "2026-06-20T00:00:00.000Z",
      },
    };
    state.afterRequest = () => state.rpc!.disconnect();
    seedThreadPanelState(target);
    expect((await useThreadActions().deleteThread(target))._tag).toBe("Failure");
    expect(state.requests.map((request) => request.action)).toEqual(["stopSession"]);
    expect(state.localEffects).toEqual([]);
    expect(threadPanelStatePresence(target)).toEqual(panelStateKept);
  });
  it.each([null, "/historical/worktree"])(
    "keeps owned state after server delete failure (historical path %s)",
    async (worktreePath) => {
      state.threads[0] = { ...state.threads[0]!, worktreePath };
      state.deny = true;
      seedThreadPanelState(target);
      expect((await useThreadActions().deleteThread(target))._tag).toBe("Failure");
      expect(state.requests.map((request) => request.action)).toEqual(["thread.delete"]);
      expect(state.localEffects).toEqual([]);
      expect(threadPanelStatePresence(target)).toEqual(panelStateKept);
    },
  );
  it.each([false, true])(
    "deletes the conversation without touching its historical worktree (runtime: %s)",
    async (hasRuntime) => {
      state.threads[0] = {
        ...state.threads[0]!,
        worktreePath: "/historical/worktree",
        runtime: hasRuntime
          ? presentThreadShell({ ...v2ThreadShell, latestRunId: RunId.make("historical-run") })
              .runtime
          : null,
      };
      const original = state.threads[0];
      seedThreadPanelState(target);
      expect((await useThreadActions().deleteThread(target))._tag).toBe("Success");
      expect(state.threads[0]).toBe(original);
      expect(state.threads[0]!.worktreePath).toBe("/historical/worktree");
      expect(state.confirm).not.toHaveBeenCalled();
      expect(state.requests.map((request) => request.action)).toEqual(
        hasRuntime ? ["stopSession", "thread.delete"] : ["thread.delete"],
      );
      expect(state.localEffects).toContain("clear-terminal-ui");
      expect(threadPanelStatePresence(target)).toEqual(panelStateCleared);
    },
  );
  it("clears the drafts of the side chats deleted with it, not forks", async () => {
    const parent = state.threads[0]!;
    state.threads.push(
      {
        ...parent,
        id: ThreadId.make("side-chat"),
        lineage: { ...parent.lineage, parentThreadId: parent.id, sideChat: true },
      },
      {
        ...parent,
        id: ThreadId.make("fork"),
        lineage: { ...parent.lineage, parentThreadId: parent.id },
      },
    );
    expect((await useThreadActions().deleteThread(target))._tag).toBe("Success");
    expect(state.localEffects).toEqual(
      expect.arrayContaining(["release-uploads:side-chat", "clear-draft:side-chat"]),
    );
    expect(state.localEffects).not.toContain("clear-draft:fork");
  });
  it("does not invent a failed Git action for historical paths", async () => {
    state.threads[0] = { ...state.threads[0]!, worktreePath: "/historical/worktree" };
    expect((await useThreadActions().deleteThread(target))._tag).toBe("Success");
    expect(state.requests.map((request) => request.action)).toEqual(["thread.delete"]);
    expect(state.toasts).toEqual([]);
    expect(state.localEffects).toContain("clear-terminal-ui");
  });
});
