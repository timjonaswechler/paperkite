import { EMPTY_APPLICATION_CHAT_TITLE } from "~/paperkite/applicationChatTitle";
import type { ProjectId, ModelSelection } from "@t3tools/contracts/single-server";
import type { RuntimeMode } from "@t3tools/contracts/single-server";
import type { ThreadRef } from "@t3tools/contracts/single-server";
import { msg } from "gt-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { m } from "~/i18n/messages";
import { threadRef as makeThreadRef } from "@t3tools/client-runtime/single-server/references";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { useRef } from "react";
import { newMessageId, newThreadId } from "~/lib/utils";
import { useComposerDraftStore } from "../../composerDraftStore";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useRightPanelStore } from "../../rightPanelStore";
import { readThreadShell, waitForThreadShell } from "../../state/entities";
import { threadCommands } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
export type SideChatMessage = Pick<
  Parameters<typeof threadCommands.startTurn.run>[1]["message"],
  "text" | "attachments" | "context"
> & {
  readonly titleSeed: string;
};

/**
 * Starts side chats from `threadRef`, or offers none when it is null. Outside applications, `open` forks the
 * thread's latest stable point, sends `message` there with `readSettings()`, the parent
 * composer's settings, and shows the tab. It resolves false when the side chat did not
 * start, or another one is still starting.
 */
export function useSideChat(input: {
  readonly threadRef: ThreadRef | null;
  /** Application chats are independent native threads. Never create a fork or a handoff. */
  readonly application?: { projectId: ProjectId; modelSelection: ModelSelection } | undefined;
  readonly readSettings: () => {
    readonly runtimeMode: RuntimeMode;
    readonly modelSelection: ModelSelection | undefined;
  };
  readonly onError: (message: string) => void;
}) {
  const pendingRef = useRef(false);
  const createThread = useAtomCommand(threadCommands.create, { reportFailure: false });
  const forkSideChat = useAtomCommand(threadCommands.forkSideChat, {
    reportFailure: false,
  });
  const deleteThread = useAtomCommand(threadCommands.delete, {
    reportFailure: false,
  });
  const setThreadRuntimeMode = useOrchestrationCommand(threadCommands.setRuntimeMode, {
    reportFailure: false,
  });
  const startThreadTurn = useOrchestrationCommand(threadCommands.startTurn, {
    reportFailure: false,
  });
  const reportFailure = (
    failure: Extract<
      AtomCommandResult<unknown, unknown>,
      {
        readonly _tag: "Failure";
      }
    >,
    fallback: string,
  ) => {
    if (isAtomCommandInterrupted(failure)) return;
    const error = squashAtomCommandFailure(failure);
    input.onError(thrownErrorMessage(error, m) ?? fallback);
  };
  const start = async (threadRef: ThreadRef, message: SideChatMessage | undefined) => {
    const { runtimeMode, modelSelection } = input.readSettings();
    const targetThreadId = newThreadId();
    const started = input.application
      ? await createThread({
          threadId: targetThreadId,
          projectId: input.application.projectId,
          title: EMPTY_APPLICATION_CHAT_TITLE,
          modelSelection: modelSelection ?? input.application.modelSelection,
          runtimeMode,
          interactionMode: "default",
          branch: null,
          worktreePath: null,
        })
      : await forkSideChat({
          sourceThreadId: threadRef.threadId,
          targetThreadId,
          title: m(msg("Side chat")),
        });
    if (started._tag === "Failure") {
      reportFailure(started, m(msg("Could not start a side chat.")));
      return false;
    }
    // Drops the empty side chat a failed start leaves behind; one that got its message stays.
    const discard = () =>
      void deleteThread({
        threadId: targetThreadId,
        onlyIfUnused: true,
      });
    const targetRef = makeThreadRef(targetThreadId);
    if (!(await waitForThreadShell(targetRef))) {
      input.onError(m(msg("The side chat was created, but it did not reach this client.")));
      discard();
      return false;
    }
    const sideChat = readThreadShell(targetRef);
    if (
      sideChat === null ||
      (input.application && sideChat.projectId !== input.application.projectId)
    ) {
      input.onError(m(msg("The side chat is no longer available.")));
      return false;
    }
    if (runtimeMode !== sideChat.runtimeMode) {
      const mode = await setThreadRuntimeMode({
        threadId: targetThreadId,
        runtimeMode,
        createdAt: new Date().toISOString(),
      });
      if (mode._tag === "Failure") {
        reportFailure(mode, m(msg("Could not set the side chat's permission mode.")));
        discard();
        return false;
      }
    }
    // Send before showing the tab: closing a tab whose side chat has no run deletes it.
    if (message) {
      const { titleSeed, ...content } = message;
      const turn = await startThreadTurn({
        threadId: targetThreadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          ...content,
        },
        ...(modelSelection === undefined
          ? {}
          : {
              modelSelection,
            }),
        titleSeed,
        runtimeMode,
        interactionMode: "default",
        createdAt: new Date().toISOString(),
      });
      if (turn._tag === "Failure") {
        reportFailure(turn, m(msg("Could not send the side chat message.")));
        discard();
        return false;
      }
    } else if (!input.application && modelSelection !== undefined) {
      useComposerDraftStore.getState().setModelSelection(targetRef, modelSelection);
    }
    useRightPanelStore.getState().openThread(threadRef, targetThreadId);
    return true;
  };
  const open = async (message?: SideChatMessage) => {
    const { threadRef } = input;
    if (!threadRef || pendingRef.current) return false;
    pendingRef.current = true;
    return start(threadRef, message).finally(() => {
      pendingRef.current = false;
    });
  };
  return {
    available: input.threadRef !== null,
    open: useStableCallback(open),
  };
}
