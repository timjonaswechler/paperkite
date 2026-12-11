import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";
import { productAcpAdapterProtocol } from "@t3tools/provider-acp/server/single-server/adapter";

const productProtocol = Native.createGrokAdapterProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>(productAcpAdapterProtocol);
export const GrokAdapterV2Driver = productProtocol.GrokAdapterV2Driver;
export type { GrokAdapterV2Options } from "../adapter.ts";

export type GrokAdapterV2DriverEnv =
  Native.GrokAdapterV2DriverEnv<McpProviderSessions.McpProviderSessions>;
