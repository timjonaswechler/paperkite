import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type * as Native from "../driver.ts";
import { makeAcpRegistryDriver } from "../driver.ts";
import { AcpRegistryAdapterV2Driver } from "./adapter.ts";

export const AcpRegistryDriver = makeAcpRegistryDriver(AcpRegistryAdapterV2Driver);

export type AcpRegistryDriverEnv =
  Native.AcpRegistryDriverEnv<McpProviderSessions.McpProviderSessions>;
