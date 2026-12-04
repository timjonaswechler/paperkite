import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";
import { productAcpAdapterProtocol } from "@t3tools/provider-acp/server/single-server/adapter";

const productProtocol = Native.createFxAdapterProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>(productAcpAdapterProtocol);
export const makeFxAdapterV2Driver = productProtocol.makeFxAdapterV2Driver;
export type { FxAdapterV2Options } from "../adapter.ts";

export type FxAdapterV2DriverEnv =
  Native.FxAdapterV2DriverEnv<McpProviderSessions.McpProviderSessions>;
