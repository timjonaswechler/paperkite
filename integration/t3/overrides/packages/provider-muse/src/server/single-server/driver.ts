import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../driver.ts";
import * as Adapter from "./adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";

const productProtocol = Native.createMuseDriverProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>({ makeMuseAdapterV2: Adapter.makeMuseAdapterV2 });
export const MuseDriver = productProtocol.MuseDriver;

export type MuseDriverEnv = Native.MuseDriverEnv<McpProviderSessions.McpProviderSessions>;
