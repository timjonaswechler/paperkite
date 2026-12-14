import { createContext, type ReactNode } from "react";
import { PanelLayoutControls } from "../components/chat/PanelLayoutControls";

export type PanelRequest = "panel" | "details";

export const ApplicationPanel = createContext<{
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
