import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";
import { productAcpAdapterProtocol } from "@t3tools/provider-acp/server/single-server/adapter";

const productProtocol = Native.createKiroAdapterProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>(productAcpAdapterProtocol);
export const makeKiroAdapterV2Driver = productProtocol.makeKiroAdapterV2Driver;
export type { KiroAdapterV2Options } from "../adapter.ts";

export type KiroAdapterV2DriverEnv =
  Native.KiroAdapterV2DriverEnv<McpProviderSessions.McpProviderSessions>;
