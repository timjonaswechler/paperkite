import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";
import { productAcpAdapterProtocol } from "@t3tools/provider-acp/server/single-server/adapter";

const productProtocol = Native.createAcpRegistryAdapterProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>(productAcpAdapterProtocol);
export const AcpRegistryAdapterV2Driver = productProtocol.AcpRegistryAdapterV2Driver;
export type { AcpRegistryAdapterV2Options } from "../adapter.ts";

export type AcpRegistryAdapterV2DriverEnv =
  Native.AcpRegistryAdapterV2DriverEnv<McpProviderSessions.McpProviderSessions>;
