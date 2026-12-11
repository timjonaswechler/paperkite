import type * as Contracts from "@t3tools/contracts/single-server";
import * as McpProviderSessions from "./McpProviderSessions.ts";
import type { McpProviderSessionConfig } from "./mcpSession.ts";
import * as ProviderAdapter from "./ProviderAdapter.ts";
import type { AdapterProjectionLeaves, AdapterProtocol } from "../adapterProtocol.ts";

export interface ProductAdapterProjectionLeaves extends AdapterProjectionLeaves {
  readonly context: Contracts.OrchestrationMessageContext;
  readonly delegatedFrom: Contracts.OrchestrationV2DelegatedFrom;
  readonly workflowRun: Contracts.OrchestrationV2WorkflowOrigin;
  readonly linkedSender: never;
  readonly remoteChild: never;
}
export const productAdapterProtocol: AdapterProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
> = {
  mcpSessions: McpProviderSessions.McpProviderSessions,
  of: (service) => {
    ProviderAdapter.ProviderAdapterV2.of(service);
    return service;
  },
};
