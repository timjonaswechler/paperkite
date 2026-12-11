import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../driver.ts";
import * as Adapter from "./adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";

const productProtocol = Native.createFxDriverProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>({ makeFxAdapterV2Driver: Adapter.makeFxAdapterV2Driver });
export const FxDriver = productProtocol.FxDriver;

export type FxDriverEnv = Native.FxDriverEnv<McpProviderSessions.McpProviderSessions>;
