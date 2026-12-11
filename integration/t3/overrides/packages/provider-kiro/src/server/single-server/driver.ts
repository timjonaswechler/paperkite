import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../driver.ts";
import * as Adapter from "./adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";

const productProtocol = Native.createKiroDriverProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>({ makeKiroAdapterV2Driver: Adapter.makeKiroAdapterV2Driver });
export const KiroDriver = productProtocol.KiroDriver;

export type KiroDriverEnv = Native.KiroDriverEnv<McpProviderSessions.McpProviderSessions>;
