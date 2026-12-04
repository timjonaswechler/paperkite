import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";
import { productAdapterProtocol } from "@t3tools/provider-core/server/single-server/adapterProtocol";

const productProtocol = Native.createOpenCodeAdapterProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>(productAdapterProtocol);
export const OpenCodeAdapterV2Driver = productProtocol.OpenCodeAdapterV2Driver;
export type { OpenCodeAdapterV2Options, OpenCodeProtocolLogEvent } from "../adapter.ts";

export type OpenCodeAdapterV2DriverEnv =
  Native.OpenCodeAdapterV2DriverEnv<McpProviderSessions.McpProviderSessions>;
