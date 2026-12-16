import { isApplicationProject } from "@t3tools/contracts/single-server/applications";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";

import {
  threadRef as makeThreadRef,
  projectRef,
  threadKey,
} from "@t3tools/client-runtime/single-server/references";
import { threadRuntimeCanArchive } from "@t3tools/client-runtime/single-server/state/models";
import {
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { canSnooze, threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import {
  AuthOrchestrationOperateScope,
  EnvironmentAuthorizationError,
  ThreadId,
  type ThreadRef,
} from "@t3tools/contracts/single-server";
import { useRouter, type RouterHistory } from "@tanstack/react-router";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import { AsyncResult } from "effect/reactivity";
import { msg } from "gt-react";

import { getFallbackThreadIdAfterDelete, pinOrderKeyBetween } from "../components/Sidebar.logic";
import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { useComposerDraftStore } from "../composerDraftStore";
import { m } from "../i18n/messages";
import { announce } from "../lib/announce";
import { refreshArchivedThreads } from "../lib/archivedThreadsState";
import { releaseComposerDraftUploads } from "../lib/composerDraftUploads";

import { readLocalApi } from "../localApi";

import { usePreviewMiniPlayerStore } from "../previewMiniPlayerStore";
import { clearThreadPreviewState } from "../previewStateStore";
import { useRightPanelStore } from "../rightPanelStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import {
  readDelegatedUnderParent,
  readServerConfigLoaded,
  readServerSupportsAutoSettleOptOut,
  readThreadRefs,
  readThreadShell,
  readThreadShells,
} from "../state/entities";
import { orchestration } from "../state/orchestration";
import { serverConfigAtom } from "../state/server";
import { readServerScope } from "../state/session";
import { threadCommands } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { useAtomQueryRunner } from "../state/use-atom-query-runner";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { useTerminalUiStateStore } from "../terminalUiStateStore";
import { buildThreadRouteParams, resolveThreadRouteRef } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import { showThreadUndoNotice } from "./showThreadUndoNotice";
import { useNewThreadHandler } from "./useHandleNewThread";
import { useClientSettings } from "./useSettings";

export class ThreadArchiveBlockedError extends Schema.TaggedError<ThreadArchiveBlockedError>()(
  "ThreadArchiveBlockedError",
  {
    threadId: ThreadId,
  },
) {
  override get message(): string {
    return m(msg("Cannot archive while the provider is active."));
  }
}
export class ThreadSettlementUnsupportedError extends Schema.TaggedError<ThreadSettlementUnsupportedError>()(
  "ThreadSettlementUnsupportedError",
  {
    threadId: ThreadId,
  },
) {
  override get message(): string {
    return m(msg("The server does not support settling yet. Update the server to use Settle."));
  }
}
export class ThreadSnoozeUnsupportedError extends Schema.TaggedError<ThreadSnoozeUnsupportedError>()(
  "ThreadSnoozeUnsupportedError",
  {
    threadId: ThreadId,
  },
) {
  override get message(): string {
    return m(msg("The server does not support snoozing yet. Update the server to use Snooze."));
  }
}
export class ThreadSnoozeBlockedError extends Schema.TaggedError<ThreadSnoozeBlockedError>()(
  "ThreadSnoozeBlockedError",
  {
    threadId: ThreadId,
  },
) {
  override get message(): string {
    return m(
      msg("This thread is waiting on you. Respond to the pending request before snoozing it."),
    );
  }
}
function topOfPinnedRunOrderKey(): string | undefined {
  let firstKey: string | null = null;
  for (const shell of readThreadShells()) {
    if (shell.pinnedAt == null || shell.pinOrderKey == null) continue;
    if (firstKey === null || shell.pinOrderKey < firstKey) firstKey = shell.pinOrderKey;
  }
  return pinOrderKeyBetween(null, firstKey) ?? undefined;
}
export class ThreadAutoSettleOptOutUnsupportedError extends Schema.TaggedError<ThreadAutoSettleOptOutUnsupportedError>()(
  "ThreadAutoSettleOptOutUnsupportedError",
  {
    threadId: ThreadId,
  },
) {
  override get message(): string {
    return m(
      msg(
        "The server does not support turning auto-settle off per thread yet. Update the server to use it.",
      ),
    );
  }
}
export class ThreadPinningUnsupportedError extends Schema.TaggedError<ThreadPinningUnsupportedError>()(
  "ThreadPinningUnsupportedError",
  {
    threadId: ThreadId,
  },
) {
  override get message(): string {
    return m(msg("The server does not support pinning yet. Update the server to use Pin."));
  }
}
export class ThreadPinReorderUnsupportedError extends Schema.TaggedError<ThreadPinReorderUnsupportedError>()(
  "ThreadPinReorderUnsupportedError",
  {
    threadId: ThreadId,
  },
) {
  override get message(): string {
    return m(
      msg(
        "The server does not support reordering pinned threads yet. Update the server to reorder pins.",
      ),
    );
  }
}
export class ThreadActiveReorderUnsupportedError extends Schema.TaggedError<ThreadActiveReorderUnsupportedError>()(
  "ThreadActiveReorderUnsupportedError",
  {
    threadId: ThreadId,
  },
) {
  override get message(): string {
    return m(msg("Update the server to reorder active threads."));
  }
}
async function requestThreadUnpinConfirmation(input: {
  enabled: boolean;
  title: string | null;
  confirm: ((message: string) => Promise<boolean>) | null;
}) {
  const { confirm } = input;
  if (!input.enabled || confirm === null) {
    return AsyncResult.success(true);
  }
  return settlePromise(() =>
    confirm(
      [
        input.title === null
          ? m(msg('Unpin thread "this thread"?'))
          : m(msg('Unpin thread "{title}"?', { title: input.title })),
        m(msg("This will move the thread out of your pinned section.")),
      ].join("\n"),
    ),
  );
}
export async function navigateAfterThreadDeletion(navigate: () => Promise<void>) {
  const result = await settlePromise(navigate);
  if (result._tag === "Failure") {
    const error = squashAtomCommandFailure(result);
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: m(msg("Thread deleted, but navigation failed")),
        description: thrownErrorMessage(error, m) ?? m(msg("An error occurred.")),
      }),
    );
  }
}
function useMarkThreadUnread() {
  const markThreadUnreadMutation = useAtomCommand(threadCommands.markUnread, {
    reportFailure: false,
  });
  const markThreadUnreadLocal = useUiStateStore((state) => state.markThreadUnread);
  return (target: ThreadRef) => {
    if (readServerConfigLoaded()) {
      void markThreadUnreadMutation({ threadId: target.threadId });
      return;
    }
    const thread = readThreadShell(target);
    markThreadUnreadLocal(threadKey(target), thread?.latestRun?.completedAt);
  };
}
export function useAcknowledgeThreadWoke() {
  const visitThreadMutation = useAtomCommand(threadCommands.visit, { reportFailure: false });
  const markThreadVisited = useUiStateStore((state) => state.markThreadVisited);
  return (target: ThreadRef, wokeAt: string) => {
    if (readServerConfigLoaded()) {
      void visitThreadMutation({ threadId: target.threadId, visitedAt: wokeAt });
      return;
    }
    markThreadVisited(threadKey(target), wokeAt);
  };
}
// These Undos restore a thread's place in the list, which archiving or deleting it ends.
const LIST_PLACEMENT_UNDO_KINDS = ["settle", "snooze", "pin"];
function expireThreadUndos(target: ThreadRef, kinds: readonly string[]) {
  for (const kind of kinds) ThreadUndo.invalidate(kind, threadKey(target));
}
function clearDeletedThreadPanelState(ref: ThreadRef) {
  clearThreadPreviewState(ref);
  useRightPanelStore.getState().removeThread(ref);
  usePreviewMiniPlayerStore.getState().removeThread(ref);
}
function threadOperationFailure() {
  return readServerScope(AuthOrchestrationOperateScope)
    ? null
    : AsyncResult.failure(
        Cause.fail(
          new EnvironmentAuthorizationError({
            message: m(msg("This connection cannot change threads.")),
            requiredScope: AuthOrchestrationOperateScope,
          }),
        ),
      );
}
export function useThreadActions() {
  const archiveThreadMutation = useOrchestrationCommand(threadCommands.archive, {
    reportFailure: false,
  });
  const unarchiveThreadMutation = useOrchestrationCommand(threadCommands.unarchive, {
    reportFailure: false,
  });
  const deleteThreadMutation = useOrchestrationCommand(threadCommands.delete, {
    reportFailure: false,
  });
  const settleThreadMutation = useOrchestrationCommand(threadCommands.settle, {
    reportFailure: false,
  });
  const unsettleThreadMutation = useOrchestrationCommand(threadCommands.unsettle, {
    reportFailure: false,
  });
  const pinThreadMutation = useOrchestrationCommand(threadCommands.pin, {
    reportFailure: false,
  });
  const unpinThreadMutation = useOrchestrationCommand(threadCommands.unpin, {
    reportFailure: false,
  });
  const setThreadAutoSettleMutation = useOrchestrationCommand(threadCommands.setAutoSettle, {
    reportFailure: false,
  });
  const reorderPinnedThreadMutation = useOrchestrationCommand(threadCommands.reorderPin, {
    reportFailure: false,
  });
  const reorderActiveThreadMutation = useOrchestrationCommand(threadCommands.reorderActive, {
    reportFailure: false,
  });
  const snoozeThreadMutation = useOrchestrationCommand(threadCommands.snooze, {
    reportFailure: false,
  });
  const unsnoozeThreadMutation = useOrchestrationCommand(threadCommands.unsnooze, {
    reportFailure: false,
  });
  const markThreadUnread = useMarkThreadUnread();
  const stopThreadSession = useOrchestrationCommand(threadCommands.stopSession);
  const loadThreadFamily = useAtomQueryRunner(orchestration.threadFamily, {
    reportFailure: false,
    refresh: true,
  });
  const sidebarThreadSortOrder = useClientSettings((settings) => settings.sidebarThreadSortOrder);
  const confirmThreadDelete = useClientSettings((settings) => settings.confirmThreadDelete);
  const confirmThreadUnpin = useClientSettings((settings) => settings.confirmThreadUnpin);
  const clearComposerDraftForThread = useComposerDraftStore((store) => store.clearDraftThread);
  const clearProjectDraftThreadById = useComposerDraftStore(
    (store) => store.clearProjectDraftThreadById,
  );
  const clearTerminalUiState = useTerminalUiStateStore((state) => state.clearTerminalUiState);
  const markThreadVisited = useUiStateStore((state) => state.markThreadVisited);
  const router = useRouter();
  const handleNewThread = useNewThreadHandler();
  const resolveThreadTarget = (target: ThreadRef) => {
    const thread = readThreadShell(target);
    if (!thread) {
      return null;
    }
    return {
      thread,
      threadRef: target,
    };
  };
  const getCurrentRouteThreadRef = () => {
    const currentRouteParams = router.state.matches[router.state.matches.length - 1]?.params ?? {};
    return resolveThreadRouteRef(currentRouteParams);
  };
  const unarchiveThread = async (
    target: ThreadRef,
    opts: {
      navigate?: boolean;
    } = {},
  ) => {
    ThreadUndo.invalidate("archive", threadKey(target));
    const result = await unarchiveThreadMutation({ threadId: target.threadId });
    if (result._tag === "Failure") {
      return result;
    }
    refreshArchivedThreads();
    if (opts.navigate) {
      return settlePromise(() =>
        router.navigate({
          to: "/threads/$threadId",
          params: buildThreadRouteParams(target),
        }),
      );
    }
    return result;
  };
  const archiveThread = async (
    target: ThreadRef,
    opts: {
      onArchived?: () => void;
    } = {},
  ) => {
    const resolved = resolveThreadTarget(target);
    if (!resolved) return AsyncResult.success(undefined);
    const { thread, threadRef } = resolved;
    if (!threadRuntimeCanArchive(thread.runtime)) {
      return AsyncResult.failure(
        Cause.fail(
          new ThreadArchiveBlockedError({
            threadId: threadRef.threadId,
          }),
        ),
      );
    }
    const requestingRouteHref = router.state.location.href;
    const currentRouteThreadRef = getCurrentRouteThreadRef();
    const shouldNavigateToDraft = currentRouteThreadRef?.threadId === threadRef.threadId;
    const action = ThreadUndo.begin("archive", threadKey(threadRef));
    const archiveResult = await archiveThreadMutation({ threadId: threadRef.threadId });
    if (archiveResult._tag === "Failure") {
      action.finish();
      return archiveResult;
    }
    expireThreadUndos(threadRef, LIST_PLACEMENT_UNDO_KINDS);
    const wokeAt = threadWokeAt(thread, { now: new Date().toISOString() });
    if (wokeAt !== null) {
      markThreadVisited(threadKey(threadRef), wokeAt);
    }
    refreshArchivedThreads();
    opts.onArchived?.();
    showThreadUndoNotice({
      action: "Archived",
      claim: action,
      undo: () => unarchiveThread(threadRef, { navigate: shouldNavigateToDraft }),
      failureTitle: m(msg("Failed to undo archive")),
    });
    if (shouldNavigateToDraft && router.state.location.href === requestingRouteHref) {
      const navigationResult = await settlePromise(() =>
        handleNewThread(projectRef(thread.projectId)),
      );
      if (navigationResult._tag === "Failure") {
        return navigationResult;
      }
      return archiveResult;
    }
    return archiveResult;
  };
  const deleteThread = async (
    target: ThreadRef,
    opts: {
      deletedThreadKeys?: ReadonlySet<string>;
    } = {},
  ) => {
    const permissionFailure = threadOperationFailure();
    if (permissionFailure) return permissionFailure;
    const resolved = resolveThreadTarget(target);
    if (!resolved) {
      let threads = readThreadRefs().flatMap((ref) => {
        const shell = readThreadShell(ref);
        return shell === null ? [] : [{ id: shell.id, lineage: shell.lineage }];
      });
      if (appAtomRegistry.get(serverConfigAtom)?.shellThreadFamilies) {
        const family = await loadThreadFamily({ threadId: target.threadId });
        if (family._tag === "Success") threads = [...family.value.threads];
      }
      const result = await deleteThreadMutation({ threadId: target.threadId });
      if (result._tag === "Success") {
        for (const ref of [
          target,
          ...threads
            .filter(
              (entry) =>
                entry.lineage.sideChat === true && entry.lineage.parentThreadId === target.threadId,
            )
            .map((entry) => makeThreadRef(entry.id)),
        ]) {
          releaseComposerDraftUploads(ref);
          clearComposerDraftForThread(ref);
        }
        expireThreadUndos(target, [...LIST_PLACEMENT_UNDO_KINDS, "archive"]);
        refreshArchivedThreads();
        clearTerminalUiState(target);
        clearDeletedThreadPanelState(target);
      }
      return result;
    }
    const { thread, threadRef } = resolved;
    const threads = readThreadRefs().flatMap((ref) => {
      const shell = readThreadShell(ref);
      return shell === null ? [] : [shell];
    });
    const deletedIds =
      opts.deletedThreadKeys && opts.deletedThreadKeys.size > 0
        ? new Set<ThreadId>(
            [...opts.deletedThreadKeys].flatMap((threadKey) => {
              const ref = makeThreadRef(ThreadId.make(threadKey));
              return ref ? [ref.threadId] : [];
            }),
          )
        : undefined;
    if (thread.runtime !== null) {
      await stopThreadSession({ threadId: threadRef.threadId });
    }
    const deletedThreadIds = deletedIds ?? new Set<ThreadId>();
    const currentRouteThreadRef = getCurrentRouteThreadRef();
    const shouldNavigateToFallback = currentRouteThreadRef?.threadId === threadRef.threadId;
    const fallbackThreadId = getFallbackThreadIdAfterDelete({
      threads: isApplicationProject(thread.projectId)
        ? threads.filter(
            (entry) => entry.projectId === thread.projectId && !entry.lineage.parentThreadId,
          )
        : threads,
      deletedThreadId: threadRef.threadId,
      deletedThreadIds,
      sortOrder: sidebarThreadSortOrder,
      now: new Date().toISOString(),
      delegatedUnderParent: readDelegatedUnderParent(),
    });
    let navigatedDuringDelete = false;
    // The missing-thread redirect and the index draft replace this entry; any other history
    // action while the delete is pending is the user's own choice, which must win.
    const onHistoryChange: Parameters<RouterHistory["subscribe"]>[0] = ({ action }) => {
      if (action.type !== "REPLACE") navigatedDuringDelete = true;
    };
    const stopWatchingHistory = router.history.subscribe(onHistoryChange);
    const deleteResult = await deleteThreadMutation({ threadId: threadRef.threadId }).finally(
      stopWatchingHistory,
    );
    if (deleteResult._tag === "Failure") {
      return deleteResult;
    }
    expireThreadUndos(threadRef, [...LIST_PLACEMENT_UNDO_KINDS, "archive"]);
    refreshArchivedThreads();
    releaseComposerDraftUploads(threadRef);
    clearComposerDraftForThread(threadRef);
    // The server deletes the thread's side chats with it.
    for (const entry of threads) {
      if (entry.lineage.sideChat !== true || entry.lineage.parentThreadId !== threadRef.threadId) {
        continue;
      }
      const sideChatRef = makeThreadRef(entry.id);
      releaseComposerDraftUploads(sideChatRef);
      clearComposerDraftForThread(sideChatRef);
    }
    clearProjectDraftThreadById(projectRef(thread.projectId), threadRef);
    clearTerminalUiState(threadRef);
    clearDeletedThreadPanelState(threadRef);
    if (shouldNavigateToFallback && !navigatedDuringDelete) {
      const fallbackThread = fallbackThreadId
        ? readThreadShell(makeThreadRef(fallbackThreadId))
        : null;
      await navigateAfterThreadDeletion(() =>
        fallbackThread
          ? router.navigate({
              to: "/threads/$threadId",
              params: buildThreadRouteParams(makeThreadRef(fallbackThread.id)),
              replace: true,
            })
          : router.navigate({ to: "/", replace: true }),
      );
    }
    return deleteResult;
  };
  const unsettleThread = async (target: ThreadRef, restoreUnsettledAt?: string | null) => {
    if (!readServerConfigLoaded()) {
      return AsyncResult.failure(
        Cause.fail(
          new ThreadSettlementUnsupportedError({
            threadId: target.threadId,
          }),
        ),
      );
    }
    ThreadUndo.invalidate("settle", threadKey(target));
    // reason "user" pins active until real activity, suppressing auto-settle.
    return unsettleThreadMutation({
      threadId: target.threadId,
      reason: "user",
      ...(restoreUnsettledAt === undefined ? {} : { restoreUnsettledAt }),
    });
  };
  const setThreadAutoSettle = async (target: ThreadRef, enabled: boolean) => {
    if (!readServerSupportsAutoSettleOptOut()) {
      return AsyncResult.failure(
        Cause.fail(
          new ThreadAutoSettleOptOutUnsupportedError({
            threadId: target.threadId,
          }),
        ),
      );
    }
    return setThreadAutoSettleMutation({ threadId: target.threadId, enabled });
  };
  const sendPin = async (
    target: ThreadRef,
    opts: {
      orderKey?: string;
    } = {},
  ) => {
    if (!readServerConfigLoaded()) {
      return AsyncResult.failure(
        Cause.fail(
          new ThreadPinningUnsupportedError({
            threadId: target.threadId,
          }),
        ),
      );
    }
    const orderKey = opts.orderKey ?? topOfPinnedRunOrderKey();
    ThreadUndo.invalidate("pin", threadKey(target));
    // Pinning clears snooze, so older Settled or Snoozed undos would fight this pin.
    ThreadUndo.invalidate("settle", threadKey(target));
    ThreadUndo.invalidate("snooze", threadKey(target));
    return pinThreadMutation({
      threadId: target.threadId,
      ...(orderKey !== undefined ? { orderKey } : {}),
    });
  };
  const pinThread = async (
    target: ThreadRef,
    opts: {
      orderKey?: string;
    } = {},
  ) => {
    const result = await sendPin(target, opts);
    if (result._tag === "Success") announce(m(msg("Pinned 1 thread")));
    return result;
  };
  const unpinThread = async (target: ThreadRef) => {
    if (!readServerConfigLoaded()) {
      return AsyncResult.failure(
        Cause.fail(
          new ThreadPinningUnsupportedError({
            threadId: target.threadId,
          }),
        ),
      );
    }
    const thread = readThreadShell(target);
    const undoPlan = ThreadUndo.planThreadUndo("unpin", thread);
    const action = ThreadUndo.begin("pin", threadKey(target));
    const result = await unpinThreadMutation({ threadId: target.threadId });
    if (result._tag === "Success" && action.isCurrent()) {
      showThreadUndoNotice({
        action: "Unpinned",
        claim: action,
        undo: () => runUndoPlan(target, undoPlan),
        failureTitle: m(msg("Failed to undo unpin")),
      });
    } else {
      action.finish();
    }
    return result;
  };
  const settleThread = async (target: ThreadRef) => {
    if (!readServerConfigLoaded()) {
      return AsyncResult.failure(
        Cause.fail(
          new ThreadSettlementUnsupportedError({
            threadId: target.threadId,
          }),
        ),
      );
    }
    const resolved = resolveThreadTarget(target);
    // oxlint-disable-next-line react/purity -- runs in an event handler (oxc#27309)
    const nowIso = new Date().toISOString();
    const wokeAt = resolved ? threadWokeAt(resolved.thread, { now: nowIso }) : null;
    const undoPlan = ThreadUndo.planThreadUndo("settle", resolved?.thread);
    // An older unpin/snooze Undo would re-pin or re-snooze, and the server
    // treats either as a promotion that un-settles; settling supersedes them.
    ThreadUndo.invalidate("pin", threadKey(target));
    ThreadUndo.invalidate("snooze", threadKey(target));
    const action = ThreadUndo.begin("settle", threadKey(target));
    const result = await settleThreadMutation({ threadId: target.threadId });
    if (result._tag !== "Success") {
      action.finish();
      return result;
    }
    if (wokeAt !== null) {
      markThreadVisited(threadKey(target), wokeAt);
    }
    showThreadUndoNotice({
      action: "Settled",
      claim: action,
      undo: () => runUndoPlan(target, undoPlan),
      failureTitle: m(msg("Failed to undo settle")),
    });
    return result;
  };
  const confirmAndUnpinThread = async (target: ThreadRef) => {
    const permissionFailure = threadOperationFailure();
    if (permissionFailure) return permissionFailure;
    const localApi = readLocalApi();
    const resolved = resolveThreadTarget(target);
    const confirmationResult = await requestThreadUnpinConfirmation({
      enabled: confirmThreadUnpin,
      title: resolved?.thread.title ?? null,
      confirm: localApi ? (message) => localApi.dialogs.confirm(message) : null,
    });
    if (confirmationResult._tag === "Failure") {
      return confirmationResult;
    }
    if (!confirmationResult.value) {
      return AsyncResult.success(undefined);
    }
    return unpinThread(target);
  };
  const reorderPinnedThread = async (target: ThreadRef, orderKey: string) => {
    if (!readServerConfigLoaded()) {
      return AsyncResult.failure(
        Cause.fail(
          new ThreadPinReorderUnsupportedError({
            threadId: target.threadId,
          }),
        ),
      );
    }
    ThreadUndo.invalidate("pin", threadKey(target));
    return reorderPinnedThreadMutation({ threadId: target.threadId, orderKey });
  };
  const reorderActiveThread = async (target: ThreadRef, orderKey: string) => {
    if (!readServerConfigLoaded()) {
      return AsyncResult.failure(
        Cause.fail(
          new ThreadActiveReorderUnsupportedError({
            threadId: target.threadId,
          }),
        ),
      );
    }
    return reorderActiveThreadMutation({ threadId: target.threadId, orderKey });
  };
  const unsnoozeThread = async (target: ThreadRef) => {
    if (!readServerConfigLoaded()) {
      return AsyncResult.failure(
        Cause.fail(
          new ThreadSnoozeUnsupportedError({
            threadId: target.threadId,
          }),
        ),
      );
    }
    ThreadUndo.invalidate("snooze", threadKey(target));
    return unsnoozeThreadMutation({ threadId: target.threadId, reason: "user" });
  };
  const snoozeThread = async (target: ThreadRef, snoozedUntil: string) => {
    if (!readServerConfigLoaded()) {
      return AsyncResult.failure(
        Cause.fail(
          new ThreadSnoozeUnsupportedError({
            threadId: target.threadId,
          }),
        ),
      );
    }
    const resolved = resolveThreadTarget(target);
    // oxlint-disable-next-line react/purity -- runs in an event handler (oxc#27309)
    if (resolved && !canSnooze(resolved.thread, { now: new Date().toISOString() })) {
      return AsyncResult.failure(
        Cause.fail(
          new ThreadSnoozeBlockedError({
            threadId: resolved.threadRef.threadId,
          }),
        ),
      );
    }
    const action = ThreadUndo.begin("snooze", threadKey(target));
    const result = await snoozeThreadMutation({ threadId: target.threadId, snoozedUntil });
    if (result._tag !== "Success") {
      action.finish();
      return result;
    }
    showThreadUndoNotice({
      action: "Snoozed",
      claim: action,
      undo: () => runUndoPlan(target, ThreadUndo.planThreadUndo("snooze")),
      failureTitle: m(msg("Failed to wake thread")),
    });
    return result;
  };
  const runUndoPlan = (target: ThreadRef, plan: ThreadUndo.ThreadUndoPlan) =>
    ThreadUndo.executeThreadUndo(
      plan,
      async (step) => {
        switch (step.action) {
          case "unsettle":
            return unsettleThread(target, step.restoreUnsettledAt);
          case "unsnooze":
            return unsnoozeThread(target);
          case "pin":
            return sendPin(target, step.orderKey === undefined ? {} : { orderKey: step.orderKey });
          case "reorderActive":
            return reorderActiveThread(target, step.orderKey);
          case "snooze":
            return snoozeThreadMutation({
              threadId: target.threadId,
              snoozedUntil: step.snoozedUntil,
            });
        }
      },
      (result) => result._tag === "Success",
    );
  const confirmAndDeleteThread = async (target: ThreadRef, knownTitle?: string) => {
    const permissionFailure = threadOperationFailure();
    if (permissionFailure) return permissionFailure;
    const localApi = readLocalApi();
    const resolved = resolveThreadTarget(target);
    if (confirmThreadDelete && localApi) {
      const title = resolved?.thread.title ?? knownTitle ?? null;
      const confirmationResult = await settlePromise(() =>
        localApi.dialogs.confirm(
          [
            title === null
              ? m(msg('Delete thread "this thread"?'))
              : m(msg('Delete thread "{title}"?', { title })),
            m(msg("This permanently clears conversation history for this thread.")),
          ].join("\n"),
          { variant: "destructive" },
        ),
      );
      if (confirmationResult._tag === "Failure") {
        return confirmationResult;
      }
      if (!confirmationResult.value) {
        return AsyncResult.success(undefined);
      }
    }
    return deleteThread(target);
  };
  return {
    archiveThread,
    unarchiveThread,
    deleteThread,
    confirmAndDeleteThread,
    settleThread,
    unsettleThread,
    snoozeThread,
    unsnoozeThread,
    pinThread,
    unpinThread,
    confirmAndUnpinThread,
    reorderPinnedThread,
    reorderActiveThread,
    markThreadUnread,
    setThreadAutoSettle,
  };
}
