import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";
import { productAdapterProtocol } from "@t3tools/provider-core/server/single-server/adapterProtocol";

const productProtocol = Native.createCursorAdapterProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>(productAdapterProtocol, "folder");
export const makeCursorAdapterV2 = productProtocol.makeCursorAdapterV2;
export {
  cursorSdkModelSelection,
  CURSOR_DEFAULT_INSTANCE_ID,
  CursorProviderCapabilitiesV2,
  cursorRuntimeAgentPolicy,
  nestedToolCallFromEnvelope,
} from "../adapter.ts";
export type { CursorRuntimeAgentPolicy, CursorAdapterV2Options } from "../adapter.ts";

export const cursorMcpServers = Native.cursorMcpServersForSession<McpProviderSessionConfig>;
export const makeCursorAgentOptions = (
  input: Parameters<typeof Native.makeCursorAgentOptionsForSession<McpProviderSessionConfig>>[0],
) => Native.makeCursorAgentOptionsForSession({ ...input, workspaceMode: "folder" });
export type CursorAdapterV2DriverEnv =
  Native.CursorAdapterV2DriverEnv<McpProviderSessions.McpProviderSessions>;
