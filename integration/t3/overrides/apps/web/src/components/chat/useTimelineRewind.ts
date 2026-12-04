import type {
  ThreadShell,
  ThreadStructure,
} from "@t3tools/client-runtime/single-server/state/models";
import {
  AuthOrchestrationOperateScope,
  type MessageId,
  type ThreadRef,
} from "@t3tools/contracts/single-server";
import type { ComposerThreadTarget } from "../../composerDraftStore";
import type { ComposerHandleRef } from "../../composerHandleContext";
import type { ChatMessage, SessionPhase } from "../../types";
import { useComposerDraftStore } from "../../composerDraftStore";
import { findRevertCheckpoint } from "../../session-logic";
import { readServerScope } from "../../state/session";
import { readServer } from "../../state/environments";
import { asset } from "../../state/assets";
import { useAtomQueryRunner } from "../../state/use-atom-query-runner";
import { openRevertConfirm } from "./ChatOverlayHosts";
import { rewindToMessage } from "./chatViewSend";
import type { ThreadId } from "@t3tools/contracts/single-server";
import type { RunId } from "@t3tools/contracts/single-server";
import type { makeThreadErrorSetter } from "../ChatView.logic";
import { msg } from "gt-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { m } from "~/i18n/messages";
import { threadRef as makeThreadRef } from "@t3tools/client-runtime/single-server/references";
import { useNavigate } from "@tanstack/react-router";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { useStableCallback } from "../../hooks/useStableCallback";
import { newThreadId } from "~/lib/utils";
import { buildThreadRouteParams } from "../../threadRoutes";
import { threadCommands } from "../../state/threads";
import { waitForThreadShell } from "../../state/entities";
import { useAtomCommand } from "../../state/use-atom-command";
export function useTimelineRewind(input: {
  readonly activeThread: ThreadShell | undefined;
  readonly activeEnvironmentUnavailable: boolean;
  readonly setThreadError: ReturnType<typeof makeThreadErrorSetter>;
  readonly routeThreadRef: ThreadRef;
  readonly routeThreadKey: string;
  readonly currentRouteThreadKeyRef: { readonly current: string | null };
  readonly serverProjection: ThreadStructure | null;
  readonly timelineMessages: ReadonlyArray<ChatMessage>;
  readonly phase: SessionPhase;
  readonly isSendBusy: boolean;
  readonly isRevertingCheckpoint: boolean;
  readonly supportsConversationRollback: boolean;
  readonly onRestorePrompt: (prompt: string) => void;
  readonly composerRef: ComposerHandleRef;
  readonly composerDraftTarget: ComposerThreadTarget;
}) {
  const { activeThread, activeEnvironmentUnavailable, setThreadError } = input;
  const navigate = useNavigate();
  const createAssetUrl = useAtomQueryRunner(asset.createUrl, {
    reportFailure: false,
    refresh: true,
  });
  const revertThreadCheckpoint = useAtomCommand(threadCommands.revertCheckpoint, {
    reportFailure: false,
  });
  const onRevertToTurnCount = async (
    turnCount: number,
    messageId: MessageId,
    confirmed = false,
  ) => {
    const { routeThreadKey, routeThreadRef, composerDraftTarget } = input;
    if (
      !activeThread ||
      input.isRevertingCheckpoint ||
      useComposerDraftStore.getState().rewindingThreadKeys.has(routeThreadKey)
    )
      return;
    if (
      !readServerScope(AuthOrchestrationOperateScope) ||
      readServer().connection.phase !== "connected" ||
      activeEnvironmentUnavailable
    ) {
      setThreadError(
        activeThread.id,
        m(msg("Reconnect the server before rewinding the conversation.")),
      );
      return;
    }
    if (!input.supportsConversationRollback) {
      setThreadError(
        activeThread.id,
        m(
          msg(
            "This provider does not support reverting conversation history. Start a new thread instead.",
          ),
        ),
      );
      return;
    }
    if (input.phase === "running" || input.isSendBusy) {
      setThreadError(
        activeThread.id,
        m(msg("Interrupt the current turn before reverting checkpoints.")),
      );
      return;
    }
    const message = input.timelineMessages.find((candidate) => candidate.id === messageId);
    if (!message || message.role !== "user") return;
    if (!confirmed) {
      openRevertConfirm(routeThreadKey, { turnCount, messageId });
      return;
    }
    useComposerDraftStore.setState((store) => ({
      rewindingThreadKeys: new Set(store.rewindingThreadKeys).add(routeThreadKey),
    }));
    setThreadError(activeThread.id, null);
    const result = await rewindToMessage({
      message,
      routeThreadRef,
      threadId: activeThread.id,
      turnCount,
      restoreFiles: false,
      checkpoint: findRevertCheckpoint(input.serverProjection, turnCount),
      draftTarget: composerDraftTarget,
      composerHasPendingAttachments: input.composerRef.current?.hasPendingAttachments() === true,
      createAssetUrl,
      revertThreadCheckpoint,
    });
    useComposerDraftStore.setState((store) => {
      const remaining = new Set(store.rewindingThreadKeys);
      remaining.delete(routeThreadKey);
      return { rewindingThreadKeys: remaining };
    });
    if (result.error !== null) {
      setThreadError(activeThread.id, result.error);
      return;
    }
    if (input.currentRouteThreadKeyRef.current === routeThreadKey) {
      input.onRestorePrompt(result.prompt);
      input.composerRef.current?.resetCursorState({
        prompt: result.prompt,
        cursor: result.prompt.length,
      });
      input.composerRef.current?.focusAtEnd();
    }
  };
  const onRevertTimelineTurnStable = useStableCallback(
    (turnCount: number, messageId: MessageId) => {
      void onRevertToTurnCount(turnCount, messageId);
    },
  );
  const onConfirmRevertStable = useStableCallback(
    (turnCount: number, messageId: MessageId, _restoreFiles: false) => {
      void onRevertToTurnCount(turnCount, messageId, true);
    },
  );
  const forkThreadFromRun = useAtomCommand(threadCommands.forkFromRun, {
    reportFailure: false,
  });
  const onForkFromRun = async (input: {
    readonly sourceThreadId: ThreadId;
    readonly runId: RunId;
  }) => {
    if (!activeThread || activeEnvironmentUnavailable) return;
    const targetThreadId = newThreadId();
    const targetThreadRef = makeThreadRef(targetThreadId);
    const result = await forkThreadFromRun({
      sourceThreadId: input.sourceThreadId,
      targetThreadId,
      runId: input.runId,
      title: `${activeThread.title} fork`,
    });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        setThreadError(
          activeThread.id,
          thrownErrorMessage(error, m) ?? m(msg("Failed to fork this response.")),
        );
      }
      return;
    }
    const targetThreadReady = await waitForThreadShell(targetThreadRef);
    if (!targetThreadReady) {
      setThreadError(
        activeThread.id,
        m(
          msg(
            "The fork was created, but its thread data did not reach this client. Reconnect and try opening it from the sidebar.",
          ),
        ),
      );
      return;
    }
    await navigate({
      to: "/threads/$threadId",
      params: buildThreadRouteParams(targetThreadRef),
    });
  };
  const onForkFromRunStable = useStableCallback(onForkFromRun);
  return {
    onForkFromRunStable,
    onRevertTimelineTurnStable,
    onConfirmRevertStable,
  };
}
