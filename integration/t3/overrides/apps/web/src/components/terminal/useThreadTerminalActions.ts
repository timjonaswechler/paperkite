import { type ThreadRef } from "@t3tools/contracts/single-server";
import { AuthTerminalOperateScope, AuthTerminalReadScope } from "@t3tools/contracts/single-server";
import { projectRef as makeProjectRef } from "@t3tools/client-runtime/single-server/references";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/single-server/state/runtime";
import { projectScriptCwd, projectScriptRuntimeEnv } from "@t3tools/shared/projectScripts";
import { nextTerminalId } from "@t3tools/shared/terminalLabels";
import { useComposerDraftStore } from "../../composerDraftStore";
import { useStableCallback } from "../../hooks/useStableCallback";
import { randomUUID } from "~/lib/utils";
import { selectThreadRightPanelState, useRightPanelStore } from "../../rightPanelStore";
import { useProject, useQuietThreadShell } from "../../state/entities";
import { readServerScope } from "../../state/session";
import { terminal } from "../../state/terminal";
import { useKnownTerminalSessions } from "../../state/terminalSessions";
import { useAtomCommand } from "../../state/use-atom-command";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../../terminalUiStateStore";
import { closingTerminalIds, holdTerminalIdWhileClosing } from "./closingTerminals";

/** Where a new terminal starts. Omitted fields fall back to the thread's project and worktree. */
export interface TerminalLaunchLocation {
  readonly cwd: string;
  readonly worktreePath: string | null;
}

/** Allocate terminal ids and launch locations centrally so all surfaces share one view of sessions. */
export function useThreadTerminalActions(threadRef: ThreadRef | null) {
  const openTerminalCommand = useAtomCommand(terminal.open, "terminal open");
  const writeTerminal = useAtomCommand(terminal.write, "terminal write");
  const closeTerminalCommand = useAtomCommand(terminal.close, "terminal close");
  const serverThread = useQuietThreadShell(threadRef);
  const draftThread = useComposerDraftStore((store) =>
    threadRef ? store.getDraftThreadByRef(threadRef) : null,
  );
  const projectRef = serverThread
    ? makeProjectRef(serverThread.projectId)
    : draftThread
      ? makeProjectRef(draftThread.projectId)
      : null;
  const project = useProject(projectRef);
  const threadWorktreePath = serverThread?.worktreePath ?? draftThread?.worktreePath ?? null;
  const knownSessions = useKnownTerminalSessions(threadRef);
  const drawerTerminalIds = useTerminalUiStateStore(
    (state) => selectThreadTerminalUiState(state.terminalUiStateByThreadKey, threadRef).terminalIds,
  );
  const panelSurfaces = useRightPanelStore(
    (state) => selectThreadRightPanelState(state.byThreadKey, threadRef).surfaces,
  );
  const canWrite = () => threadRef !== null && readServerScope(AuthTerminalOperateScope);

  // Server lists lag and colliding ids share a PTY; without read access, suffix ids to avoid unseen sessions.
  const allocateTerminalId = () => {
    const ids = new Set([
      ...(knownSessions ?? []).map((session) => session.target.terminalId),
      ...drawerTerminalIds,
      ...panelSurfaces.flatMap((surface) =>
        surface.kind === "terminal" ? surface.terminalIds : [],
      ),
      ...(threadRef ? closingTerminalIds(threadRef) : []),
    ]);
    const canReuse =
      knownSessions !== null && threadRef !== null && readServerScope(AuthTerminalReadScope);
    return nextTerminalId([...ids], canReuse ? undefined : randomUUID());
  };
  const defaultLaunchLocation = (): TerminalLaunchLocation | null =>
    project
      ? {
          cwd: projectScriptCwd({
            project: {
              cwd: project.workspaceRoot,
            },
            worktreePath: threadWorktreePath,
          }),
          worktreePath: threadWorktreePath,
        }
      : null;

  /** place mounts the destination before the server open resolves. */
  const launchTerminal = (input: {
    readonly place: (terminalId: string) => void;
    readonly terminalId?: string;
    readonly location?: TerminalLaunchLocation | null;
    readonly extraEnv?: Record<string, string>;
    readonly stopOnSettle?: boolean;
    readonly size?: {
      readonly cols: number;
      readonly rows: number;
    };
  }) => {
    if (!threadRef || !canWrite() || !project) return null;
    const location = input.location ?? defaultLaunchLocation();
    if (!location) return null;
    const terminalId = input.terminalId ?? allocateTerminalId();
    input.place(terminalId);
    const result = openTerminalCommand({
      threadId: threadRef.threadId,
      terminalId,
      cwd: location.cwd,
      ...(location.worktreePath !== null
        ? {
            worktreePath: location.worktreePath,
          }
        : {}),
      env: projectScriptRuntimeEnv({
        project: {
          cwd: project.workspaceRoot,
        },
        worktreePath: location.worktreePath,
        ...(input.extraEnv
          ? {
              extraEnv: input.extraEnv,
            }
          : {}),
      }),
      ...input.size,
      ...(input.stopOnSettle !== undefined
        ? {
            stopOnSettle: input.stopOnSettle,
          }
        : {}),
    });
    return {
      terminalId,
      result,
    };
  };

  /** Ends a session and deletes its history. A failed close falls back to typing `exit`. */
  const closeTerminalSession = (terminalId: string, target = threadRef) => {
    if (!target || !readServerScope(AuthTerminalOperateScope)) return;
    const threadId = target.threadId;
    void holdTerminalIdWhileClosing(target, terminalId, async () => {
      const closeResult = await closeTerminalCommand({
        threadId,
        terminalId,
        deleteHistory: true,
      });
      if (
        closeResult._tag === "Failure" &&
        !isAtomCommandInterrupted(closeResult) &&
        readServerScope(AuthTerminalOperateScope)
      ) {
        await writeTerminal({
          threadId,
          terminalId,
          data: "exit\n",
        });
      }
    });
  };
  const writeToTerminal = (terminalId: string, data: string) => {
    if (!threadRef || !canWrite()) return null;
    return writeTerminal({
      threadId: threadRef.threadId,
      terminalId,
      data,
    });
  };
  return {
    canWrite: useStableCallback(canWrite),
    allocateTerminalId: useStableCallback(allocateTerminalId),
    launchTerminal: useStableCallback(launchTerminal),
    closeTerminalSession: useStableCallback(closeTerminalSession),
    writeToTerminal: useStableCallback(writeToTerminal),
  };
}
