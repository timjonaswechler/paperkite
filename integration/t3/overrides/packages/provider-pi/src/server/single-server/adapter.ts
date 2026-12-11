import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";
import { productAdapterProtocol } from "@t3tools/provider-core/server/single-server/adapterProtocol";

const productProtocol = Native.createPiAdapterProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>(productAdapterProtocol);
export const makePiAdapterV2 = productProtocol.makePiAdapterV2;
export const PiAdapterV2Driver = productProtocol.PiAdapterV2Driver;
export { PI_PROVIDER } from "../adapter.ts";
export type { PiAdapterV2Options } from "../adapter.ts";

export type PiAdapterV2DriverEnv =
  Native.PiAdapterV2DriverEnv<McpProviderSessions.McpProviderSessions>;
