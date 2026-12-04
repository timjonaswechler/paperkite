import { type ProviderInteractionMode } from "@t3tools/contracts/single-server";
import { type RunId } from "@t3tools/contracts/single-server";
import { type RuntimeMode } from "@t3tools/contracts/single-server";
import type { ThreadShell } from "@t3tools/client-runtime/single-server/state/models";
import type { ComposerHandleRef } from "../../composerHandleContext";
import type { makeThreadErrorSetter } from "../ChatView.logic";
import type { useTimelineFollow } from "./useTimelineFollow";
import type { useUsageLimitsPanel } from "./useUsageLimitsPanel";
import { msg } from "gt-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { m } from "~/i18n/messages";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { useState } from "react";
import { newMessageId } from "~/lib/utils";
import { DEFAULT_INTERACTION_MODE } from "../../types";
import { threadCommands } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { draftSendState } from "./chatViewSend";
interface ComposerResumeInput {
  readonly routeThreadKey: string;
  readonly currentRouteThreadKeyRef: {
    readonly current: string | null;
  };
  readonly activeThread: ThreadShell | undefined;
  readonly resumableRunId: RunId | null;
  readonly hasHeldQueuedRuns: boolean;
  readonly canResume: boolean;
  readonly isSendBusy: boolean;
  readonly isRevertingCheckpoint: boolean;
  readonly threadDetailLoading: boolean;
  readonly activeEnvironmentUnavailable: boolean;
  readonly runtimeMode: RuntimeMode;
  readonly localCheckoutBranchMismatch: {
    readonly currentBranch: string;
  } | null;
  readonly composerRef: ComposerHandleRef;
  readonly persistThreadSettingsForNextTurn: (input: {
    threadId: ThreadShell["id"];
    createdAt: string;
    branch?: string;
    runtimeMode: RuntimeMode;
    interactionMode: ProviderInteractionMode;
  }) => Promise<AtomCommandResult<void, unknown>>;
  readonly clearUsageLimitsFor: ReturnType<typeof useUsageLimitsPanel>["clearFor"];
  readonly scrollToEnd: ReturnType<typeof useTimelineFollow>["scrollToEnd"];
  readonly setThreadError: ReturnType<typeof makeThreadErrorSetter>;
}

/**
 * Resumes an interrupted run and/or releases the turns held
 * in its queue. Shares the per-route send lock with the composer's send paths.
 */
export function useComposerResume(input: ComposerResumeInput) {
  const {
    routeThreadKey,
    currentRouteThreadKeyRef,
    activeThread,
    resumableRunId,
    hasHeldQueuedRuns,
    canResume,
    isSendBusy,
    isRevertingCheckpoint,
    threadDetailLoading,
    activeEnvironmentUnavailable,
    runtimeMode,
    localCheckoutBranchMismatch,
    composerRef,
    persistThreadSettingsForNextTurn,
    clearUsageLimitsFor,
    scrollToEnd,
    setThreadError,
  } = input;
  const startThreadTurn = useOrchestrationCommand(threadCommands.startTurn, {
    reportFailure: false,
  });
  const resumeThreadQueue = useOrchestrationCommand(threadCommands.resumeThreadQueue, {
    reportFailure: false,
  });
  const [resumingThreadKeys, setResumingThreadKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const isResuming = resumingThreadKeys.has(routeThreadKey);
  const { sendInFlight: sendInFlightRef } = draftSendState(routeThreadKey);
  const onResume = async () => {
    if (
      !activeThread ||
      !canResume ||
      isSendBusy ||
      isResuming ||
      isRevertingCheckpoint ||
      threadDetailLoading ||
      activeEnvironmentUnavailable ||
      sendInFlightRef.current
    ) {
      return;
    }
    const threadId = activeThread.id;
    sendInFlightRef.current = true;
    setResumingThreadKeys((current) => new Set(current).add(routeThreadKey));
    setThreadError(threadId, null);
    // Commands settle into a result, so this always runs.
    const resume = async () => {
      if (resumableRunId === null) {
        return resumeThreadQueue({
          threadId,
        });
      }
      // Read before the first await: the composer follows the route, so after the user switches
      // threads it holds the other thread's model.
      const modelSelection = composerRef.current?.getSendContext().selectedModelSelection;
      const createdAt = new Date().toISOString();
      const settingsResult = await persistThreadSettingsForNextTurn({
        threadId,
        createdAt,
        ...(localCheckoutBranchMismatch
          ? {
              branch: localCheckoutBranchMismatch.currentBranch,
            }
          : {}),
        runtimeMode,
        interactionMode: DEFAULT_INTERACTION_MODE,
      });
      if (settingsResult._tag === "Failure") return settingsResult;
      const turnResult = await startThreadTurn({
        threadId,
        manualContinuationOfRunId: resumableRunId,
        ...(modelSelection
          ? {
              modelSelection,
            }
          : {}),
        message: {
          messageId: newMessageId(),
          role: "user",
          text: "",
          attachments: [],
        },
        runtimeMode,
        interactionMode: DEFAULT_INTERACTION_MODE,
        dispatchMode: "start",
      });
      if (turnResult._tag === "Failure" || !hasHeldQueuedRuns) return turnResult;
      clearUsageLimitsFor(routeThreadKey);
      return resumeThreadQueue({
        threadId,
      });
    };
    const result = await resume();
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        setThreadError(
          threadId,
          thrownErrorMessage(error, m) ?? m(msg("Could not resume thread.")),
        );
      }
    } else {
      clearUsageLimitsFor(routeThreadKey);
      if (currentRouteThreadKeyRef.current === routeThreadKey) scrollToEnd();
    }
    sendInFlightRef.current = false;
    setResumingThreadKeys((current) => {
      const next = new Set(current);
      next.delete(routeThreadKey);
      return next;
    });
  };
  return {
    onResume,
    isResuming,
  };
}
