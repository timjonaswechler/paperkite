import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../driver.ts";
import * as Adapter from "./adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";

const productProtocol = Native.createCursorDriverProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>(Adapter, "folder");
export const CursorDriver = productProtocol.CursorDriver;

export type CursorDriverEnv = Native.CursorDriverEnv<McpProviderSessions.McpProviderSessions>;
