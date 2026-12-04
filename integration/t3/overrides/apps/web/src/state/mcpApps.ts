import {
  createRpcCommand,
  createRpcQueryAtomFamily,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { WS_METHODS } from "@t3tools/contracts/single-server";
import { connectionAtomRuntime } from "../connection/runtime";
export const mcpApp = {
  callTool: createRpcCommand(connectionAtomRuntime, {
    label: "server-command:mcp-apps:call-tool",
    tag: WS_METHODS.mcpAppsCallTool,
  }),
  toolInfo: createRpcCommand(connectionAtomRuntime, {
    label: "server-command:mcp-apps:tool-info",
    tag: WS_METHODS.mcpAppsToolInfo,
  }),
  toolInfoQuery: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:mcp-apps:tool-info",
    tag: WS_METHODS.mcpAppsToolInfo,
  }),
  readResource: createRpcCommand(connectionAtomRuntime, {
    label: "server-command:mcp-apps:read-resource",
    tag: WS_METHODS.mcpAppsReadResource,
  }),
  updateModelContext: createRpcCommand(connectionAtomRuntime, {
    label: "server-command:mcp-apps:update-model-context",
    tag: WS_METHODS.mcpAppsUpdateModelContext,
  }),
};
