import { threadKey } from "@t3tools/client-runtime/single-server/references";
import type { ThreadId, ThreadRef } from "@t3tools/contracts/single-server";
import {
  createContext,
  useLayoutEffect,
  useRef,
  type ContextType,
  type ReactNode,
  type Ref,
} from "react";
import { useRightPanelStore } from "../rightPanelStore";
import { PanelLayoutControls } from "../components/chat/PanelLayoutControls";

export type PanelRequest = "panel" | "details";

export const ApplicationSubagentContext = createContext<"running" | "finished" | null>(null);

export const ApplicationHeaderRef = createContext<Ref<HTMLDivElement>>(null);

export const ApplicationPanel = createContext<{
  projectId: string;
  guardNavigation: (action: () => void) => void;
  overview: (details: ReactNode) => ReactNode;
  takeRequest: () => PanelRequest | null;
} | null>(null);

/** Resolve an explicit toolbar action or a fresh conversation link once per visit. */
export function useApplicationPanelEntry({
  workspace,
  projectId,
  thread,
  routeKind,
  togglePanel,
}: {
  workspace: ContextType<typeof ApplicationPanel>;
  projectId: string | undefined;
  thread: ThreadRef | null;
  routeKind: "server" | "draft";
  togglePanel: () => void;
}) {
  const entered = useRef<ThreadId | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- consume the initial request once the project and its native panel are ready
  useLayoutEffect(() => {
    if (
      !workspace ||
      !thread ||
      projectId !== workspace.projectId ||
      entered.current === thread.threadId
    )
      return;
    entered.current = thread.threadId;
    const request = workspace.takeRequest();
    const panels = useRightPanelStore.getState();
    const layout = panels.byThreadKey[threadKey(thread)];
    if (request === "details") {
      panels.setThreadPanelOpen(thread, "popover", true);
    } else if (request === "panel") {
      if (!layout?.isOpen) togglePanel();
    } else if (routeKind === "server" && !layout && panels.getUserActionRevision(thread) === 0) {
      // Respect existing tabs, including an explicit close of the last one.
      panels.open(thread, "assistant");
    }
  }, [workspace, projectId, thread, routeKind, togglePanel]);
}

// The native controls in ChatView take over once a workspace draft or conversation is mounted.
export function ApplicationPanelControls({
  available,
  open,
}: {
  available: boolean;
  open: (request: PanelRequest) => void;
}) {
  return (
    <PanelLayoutControls
      showThreadPanelControl={available}
      threadPanelOpen={false}
      threadPanelPresentation="inline"
      threadPanelShortcutLabel={null}
      onToggleThreadPanel={() => open("details")}
      showTerminalControl={false}
      terminalAvailable={false}
      terminalOpen={false}
      terminalShortcutLabel={null}
      onToggleTerminal={() => {}}
      rightPanelAvailable={available}
      rightPanelOpen={false}
      rightPanelShortcutLabel={null}
      onToggleRightPanel={() => open("panel")}
    />
  );
}
