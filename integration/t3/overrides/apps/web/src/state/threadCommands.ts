import {
  createAtomCommandScheduler,
  createCommand,
  createRpcCommand,
  type AtomCommand,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { ThreadHistoryController } from "@t3tools/client-runtime/single-server/state/threads";
import {
  CommandId,
  WS_METHODS,
  type ModelSelection,
  type OrchestrationV2ShellSnapshot,
  type ThreadId,
} from "@t3tools/contracts/single-server";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { Atom } from "effect/reactivity";
import { serverConnection } from "../connection/catalog";
import { connectionAtomRuntime } from "../connection/runtime";
import * as Operations from "./operations";
import { createOptimisticThreadLifecycle } from "./threadLifecycle";
import { waitForTitleRegenerationOutcome } from "./threadTitleRegeneration";

export function createThreadCommands(
  sourceSnapshotAtom: Atom.Atom<OrchestrationV2ShellSnapshot | null>,
) {
  const scheduler = createAtomCommandScheduler();
  const concurrency = {
    mode: "serial" as const,
    key: (input: unknown) => {
      if (typeof input !== "object" || input === null) return "threads";
      if ("threadId" in input) return String(input.threadId);
      if ("sourceThreadId" in input) return String(input.sourceThreadId);
      if ("targetThreadId" in input) return String(input.targetThreadId);
      return "threads";
    },
  };
  const signedInAt = Atom.family((_key: string) =>
    Atom.make<number | null>(null).pipe(Atom.keepAlive),
  );
  const signedInKey = (input: { threadId: ThreadId; server: string }) =>
    JSON.stringify([input.threadId, input.server]);
  const rowActionsAtom = Atom.make(0).pipe(Atom.keepAlive);
  const sent = {
    create: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:create",
      execute: Operations.createThread,
      scheduler,
      concurrency,
    }),
    delete: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:delete",
      execute: Operations.deleteThread,
      scheduler,
      concurrency,
    }),
    archive: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:archive",
      execute: Operations.archiveThread,
      scheduler,
      concurrency,
    }),
    unarchive: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:unarchive",
      execute: Operations.unarchiveThread,
      scheduler,
      concurrency,
    }),
    settle: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:settle",
      execute: Operations.settleThread,
      scheduler,
      concurrency,
    }),
    unsettle: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:unsettle",
      execute: Operations.unsettleThread,
      scheduler,
      concurrency,
    }),
    snooze: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:snooze",
      execute: Operations.snoozeThread,
      scheduler,
      concurrency,
    }),
    unsnooze: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:unsnooze",
      execute: Operations.unsnoozeThread,
      scheduler,
      concurrency,
    }),
    pin: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:pin",
      execute: Operations.pinThread,
      scheduler,
      concurrency,
    }),
    unpin: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:unpin",
      execute: Operations.unpinThread,
      scheduler,
      concurrency,
    }),
    reorderPin: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:reorder-pin",
      execute: Operations.reorderPinnedThread,
      scheduler,
      concurrency,
    }),
    setAutoSettle: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:set-auto-settle",
      execute: Operations.setThreadAutoSettle,
      scheduler,
      concurrency,
    }),
    reorderActive: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:reorder-active",
      execute: Operations.reorderActiveThread,
      scheduler,
      concurrency,
    }),
    visit: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:visit",
      execute: Operations.visitThread,
      scheduler,
      concurrency,
    }),
    markUnread: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:mark-unread",
      execute: Operations.markThreadUnread,
      scheduler,
      concurrency,
    }),
    updateMetadata: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:update-metadata",
      execute: Operations.updateThreadMetadata,
      scheduler,
      concurrency,
    }),
    setRuntimeMode: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:set-runtime-mode",
      execute: Operations.setThreadRuntimeMode,
      scheduler,
      concurrency,
    }),
    setInteractionMode: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:set-interaction-mode",
      execute: Operations.setThreadInteractionMode,
      scheduler,
      concurrency,
    }),
    startTurn: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:start-turn",
      execute: Operations.startThreadTurn,
      scheduler,
      concurrency,
    }),
    respondToApproval: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:respond-to-approval",
      execute: Operations.respondToThreadApproval,
      scheduler,
      concurrency,
    }),
    respondToUserInput: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:respond-to-user-input",
      execute: Operations.respondToThreadUserInput,
      scheduler,
      concurrency,
    }),
    dismissUserInput: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:dismiss-user-input",
      execute: Operations.dismissThreadUserInput,
      scheduler,
      concurrency,
    }),
    revertCheckpoint: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:revert-checkpoint",
      execute: Operations.revertThreadCheckpoint,
      scheduler,
      concurrency,
    }),
    stopSession: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:stop-session",
      execute: Operations.stopThreadSession,
      scheduler,
      concurrency,
    }),
    forkFromRun: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:fork-from-run",
      execute: Operations.forkThreadFromRun,
      scheduler,
      concurrency,
    }),
    forkSideChat: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:fork-side-chat",
      execute: Operations.forkSideChat,
      scheduler,
      concurrency,
    }),
    mergeBack: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:merge-back",
      execute: Operations.mergeThreadBack,
      scheduler,
      concurrency,
    }),
    resumeThreadQueue: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:resume-queue",
      execute: Operations.resumeThreadQueue,
      scheduler,
      concurrency,
    }),
    promoteQueuedRun: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:promote-queued-run",
      execute: Operations.promoteQueuedRun,
      scheduler,
      concurrency,
    }),
    cancelQueuedRun: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:cancel-queued-run",
      execute: Operations.cancelQueuedRun,
      scheduler,
      concurrency,
    }),
    retryWorkspacePreparation: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:retry-workspace-preparation",
      execute: Operations.retryWorkspacePreparation,
      scheduler,
      concurrency,
    }),
    editQueuedRun: createCommand(connectionAtomRuntime, {
      label: "server-data:commands:thread:edit-queued-run",
      execute: Operations.editQueuedRun,
      scheduler,
      concurrency,
    }),
    setModelSelection: createCommand(connectionAtomRuntime, {
      label: "thread:model-selection",
      execute: (
        input: Operations.UpdateThreadMetadataInput & { readonly modelSelection: ModelSelection },
      ) => Operations.updateThreadMetadata(input),
      scheduler,
      concurrency,
    }),
    armTitleRegeneration: createCommand(connectionAtomRuntime, {
      label: "thread:regenerate-title",
      execute: Effect.fn("ThreadCommands.regenerateTitle")(function* (input: {
        threadId: ThreadId;
      }) {
        const random = yield* SecureRandom.SecureRandom;
        const requestId = CommandId.make(yield* random.uuidV4());
        const result = yield* Operations.updateThreadMetadata({
          ...input,
          regenerateTitle: true,
          commandId: requestId,
        });
        return { requestId, sequence: result.sequence };
      }),
      scheduler,
      concurrency,
    }),
    interruptTurn: createCommand(connectionAtomRuntime, {
      label: "thread:interrupt",
      execute: (input: Operations.InterruptThreadTurnInput) =>
        Operations.interruptThreadTurn(input).pipe(
          Effect.ensuring(
            Effect.flatMap(ThreadHistoryController.ThreadHistoryController, (controller) =>
              controller.reconcilePendingWork(input.threadId),
            ).pipe(Effect.forkDetach, Effect.asVoid),
          ),
        ),
      scheduler,
      concurrency,
    }),
    loadEarlierHistory: createCommand(connectionAtomRuntime, {
      label: "thread:load-history",
      execute: (input: { threadId: ThreadId; throughEntryId?: string; workAnchorId?: string }) =>
        Effect.flatMap(ThreadHistoryController.ThreadHistoryController, (controller) =>
          controller.loadEarlier(input.threadId, input.throughEntryId, input.workAnchorId),
        ),
      scheduler,
      concurrency: { mode: "serial", key: (input) => `history:${input.threadId}` },
    }),
    uploadFeedback: createRpcCommand(connectionAtomRuntime, {
      label: "thread:feedback",
      tag: WS_METHODS.providerUploadFeedback,
      scheduler,
      concurrency,
    }),
    mcpSignInStart: createRpcCommand(connectionAtomRuntime, {
      label: "thread:mcp-sign-in-start",
      tag: WS_METHODS.providerMcpSignInStart,
      onSuccess: (input, registry, result) =>
        Effect.sync(() => {
          if (result.signedInAt !== null)
            registry.set(signedInAt(signedInKey(input)), Date.parse(result.signedInAt));
        }),
    }),
    mcpSignInComplete: createRpcCommand(connectionAtomRuntime, {
      label: "thread:mcp-sign-in-complete",
      tag: WS_METHODS.providerMcpSignInComplete,
      onSuccess: (input, registry, result) =>
        Effect.sync(() =>
          registry.set(signedInAt(signedInKey(input)), Date.parse(result.signedInAt)),
        ),
    }),
    mcpSignedInAtom: (input: { threadId: ThreadId; server: string; noticeAt: number }) =>
      Atom.map(signedInAt(signedInKey(input)), (at) => at !== null && input.noticeAt <= at),
  };

  const disconnected = Atom.make(
    (get) => get(serverConnection.stateValueAtom).phase !== "connected",
  );
  const regenerateTitle = {
    ...sent.armTitleRegeneration,
    run: (
      registry: Parameters<typeof sent.armTitleRegeneration.run>[0],
      input: Parameters<typeof sent.armTitleRegeneration.run>[1],
    ) =>
      sent.armTitleRegeneration
        .run(registry, input)
        .pipe(
          Effect.flatMap((armed) =>
            waitForTitleRegenerationOutcome(
              registry,
              { snapshot: sourceSnapshotAtom, disconnected },
              { threadId: input.threadId, ...armed },
            ),
          ),
        ),
  };
  const rowAction = <Input, A, E>(
    command: AtomCommand<Input, A, E> & {
      readonly permissionAtom: (input?: Input) => Atom.Atom<boolean>;
    },
  ) => ({
    ...command,
    run: (registry: Parameters<typeof command.run>[0], input: Input) =>
      Effect.suspend(() => {
        registry.update(rowActionsAtom, (count) => count + 1);
        return command.run(registry, input);
      }),
  });
  const commands = {
    ...sent,
    regenerateTitle,
    delete: rowAction(sent.delete),
    archive: rowAction(sent.archive),
    unarchive: rowAction(sent.unarchive),
    settle: rowAction(sent.settle),
    unsettle: rowAction(sent.unsettle),
    snooze: rowAction(sent.snooze),
    unsnooze: rowAction(sent.unsnooze),
    pin: rowAction(sent.pin),
    unpin: rowAction(sent.unpin),
  };
  const optimistic = createOptimisticThreadLifecycle(sourceSnapshotAtom);
  return {
    ...commands,
    rowActionsAtom,
    mcpSignedInAtom: sent.mcpSignedInAtom,
    snapshotAtom: optimistic.snapshotAtom,
    pendingThreadIdsAtom: optimistic.pendingThreadIdsAtom,
    settle: optimistic.wrap(commands.settle, (thread, _input, now, accepted) =>
      !accepted &&
      (thread.pendingRuntimeRequest !== null ||
        ["preparing", "queued", "starting", "running", "waiting"].includes(thread.status))
        ? thread
        : {
            ...thread,
            pendingRuntimeRequest: null,
            settledOverride: "settled",
            settledAt: thread.settledOverride === "settled" ? (thread.settledAt ?? now) : now,
            unsettledAt: null,
            activeOrderKey: null,
            pinnedAt: null,
            pinOrderKey: null,
            snoozedAt: null,
            snoozedUntil: null,
          },
    ),
    unsettle: optimistic.wrap(commands.unsettle, (thread, input, now) => ({
      ...thread,
      settledOverride: input.reason === "user" ? "active" : null,
      settledAt: null,
      unsettledAt:
        thread.settledOverride === "active"
          ? (thread.unsettledAt ?? null)
          : input.restoreUnsettledAt === undefined
            ? now
            : input.restoreUnsettledAt === null
              ? null
              : DateTime.makeUnsafe(input.restoreUnsettledAt),
    })),
    snooze: optimistic.wrap(commands.snooze, (thread, input, now, accepted) =>
      (!accepted &&
        ((thread.pendingRuntimeRequest !== null &&
          thread.pendingRuntimeRequest.kind !== "user_input") ||
          ["preparing", "queued", "starting"].includes(thread.status))) ||
      !(Date.parse(input.snoozedUntil) > DateTime.toEpochMillis(now))
        ? thread
        : {
            ...thread,
            snoozedUntil: DateTime.makeUnsafe(input.snoozedUntil),
            snoozedAt: now,
          },
    ),
    unsnooze: optimistic.wrap(commands.unsnooze, (thread) => ({
      ...thread,
      snoozedUntil: null,
      snoozedAt: null,
    })),
    setAutoSettle: optimistic.wrap(commands.setAutoSettle, (thread, input, now) => ({
      ...thread,
      autoSettleDisabledAt: input.enabled ? null : (thread.autoSettleDisabledAt ?? now),
    })),
    pin: optimistic.wrap(commands.pin, (thread, input, now) => ({
      ...thread,
      pinnedAt: thread.pinnedAt ?? now,
      pinOrderKey: thread.pinnedAt == null ? (input.orderKey ?? null) : thread.pinOrderKey,
      ...(thread.settledOverride === "settled"
        ? {
            settledOverride: "active" as const,
            settledAt: null,
            unsettledAt: now,
          }
        : {}),
      snoozedUntil: null,
      snoozedAt: null,
    })),
    unpin: optimistic.wrap(commands.unpin, (thread) => ({
      ...thread,
      pinnedAt: null,
      pinOrderKey: null,
    })),
    reorderPin: optimistic.wrap(commands.reorderPin, (thread, input) => ({
      ...thread,
      pinOrderKey: input.orderKey,
    })),
    reorderActive: optimistic.wrap(commands.reorderActive, (thread, input) => ({
      ...thread,
      activeOrderKey: input.orderKey,
    })),
    // Shown at once, so a composer that releases its accepted pick keeps showing it.
    setModelSelection: optimistic.wrap(commands.setModelSelection, (thread, input) => ({
      ...thread,
      modelSelection: input.modelSelection,
    })),
  };
}
