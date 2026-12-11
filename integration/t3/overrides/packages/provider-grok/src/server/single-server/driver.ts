import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../driver.ts";
import * as Adapter from "./adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";

const productProtocol = Native.createGrokDriverProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>({ GrokAdapterV2Driver: Adapter.GrokAdapterV2Driver });
export const GrokDriver = productProtocol.GrokDriver;

export type GrokDriverEnv = Native.GrokDriverEnv<McpProviderSessions.McpProviderSessions>;
