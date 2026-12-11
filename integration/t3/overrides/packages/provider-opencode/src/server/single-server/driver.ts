import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../driver.ts";
import * as Adapter from "./adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";
import * as Adapter2 from "./v2/adapter.ts";

const productProtocol = Native.createOpenCodeDriverProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>({ OpenCodeAdapterV2Driver: Adapter.OpenCodeAdapterV2Driver }, { make: Adapter2.make });
export const OpenCodeDriver = productProtocol.OpenCodeDriver;

export type OpenCodeDriverEnv = Native.OpenCodeDriverEnv<McpProviderSessions.McpProviderSessions>;
