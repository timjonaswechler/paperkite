import { createContext, type ReactNode, type Ref } from "react";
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
