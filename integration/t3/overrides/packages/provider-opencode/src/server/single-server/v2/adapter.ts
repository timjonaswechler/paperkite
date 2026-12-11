import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../../v2/adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";
import { productAdapterProtocol } from "@t3tools/provider-core/server/single-server/adapterProtocol";

const productProtocol = Native.createOpenCode2AdapterProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>(productAdapterProtocol, { sequenceContinuationsWithEvents: true });
export const make = productProtocol.make;
