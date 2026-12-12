import {
  createContext,
  type ComponentPropsWithoutRef,
  type ContextType,
  type ReactNode,
} from "react";
import { PanelLayoutControls } from "../components/chat/PanelLayoutControls";

export type PanelRequest = "panel";

export const ApplicationPanel = createContext<{
  overview: ReactNode;
  chatHeader: ReactNode;
  showChat: boolean;
  openChat: () => void;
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
      showThreadPanelControl={false}
      threadPanelOpen={false}
      threadPanelPresentation="inline"
      threadPanelShortcutLabel={null}
      onToggleThreadPanel={() => {}}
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

export function ApplicationPanelBody({
  workspace,
  children,
  ...props
}: ComponentPropsWithoutRef<"div"> & {
  workspace: ContextType<typeof ApplicationPanel>;
}) {
  return (
    <div {...props}>
      {workspace ? (
        <div className="flex min-h-0 min-w-0 flex-1">
          {workspace.overview}
          <aside
            hidden={!workspace.showChat}
            className="fixed inset-0 z-30 flex min-h-0 min-w-0 flex-col border-l bg-background md:static md:z-auto md:w-[44%] md:min-w-80"
          >
            {workspace.chatHeader}
            {children}
          </aside>
        </div>
      ) : (
        children
      )}
    </div>
  );
}
