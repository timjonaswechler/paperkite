import { useMessages } from "gt-react";
import { agentSessionScan } from "../state/agentSessions";
import { useServerQuery } from "../state/query";
export function useProjectScan() {
  return useServerQuery(agentSessionScan({}), useMessages());
}
