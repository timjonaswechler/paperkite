import { useServer } from "../../state/environments";
export function useWorkflowsAvailable(): boolean {
  const current = useServer();
  return (
    current.connection.phase === "connected" &&
    current.serverConfig?.settings.workflowsEnabled === true
  );
}
