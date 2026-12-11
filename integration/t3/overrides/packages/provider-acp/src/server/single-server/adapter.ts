import type * as McpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Native from "../adapter.ts";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";
import { productAdapterProtocol } from "@t3tools/provider-core/server/single-server/adapterProtocol";

const productProtocol = Native.createAcpAdapterProtocol<
  ProductAdapterProjectionLeaves,
  McpProviderSessionConfig,
  McpProviderSessions.McpProviderSessions
>(productAdapterProtocol);
export const productAcpAdapterProtocol = productProtocol;
export const acpPostSettleWakeEvidence = productProtocol.acpPostSettleWakeEvidence;
export const acpPostSettleContinuationOfferEvidence =
  productProtocol.acpPostSettleContinuationOfferEvidence;
export const makeAcpAdapterV2 = productProtocol.makeAcpAdapterV2;
export {
  acpPerTurnPromptUsage,
  acpScopedNativeId,
  AcpProviderCapabilitiesV2,
  acpToolCallSnippetEdit,
  acpToolCallDiffPatch,
} from "../adapter.ts";
export type {
  AcpAdapterV2RuntimeInput,
  AcpAdapterV2NativeLogging,
  AcpAdapterV2UserInputRequest,
  AcpAdapterV2ExtensionContext,
  AcpSubagentSessionEvent,
  AcpAdapterV2SubagentUpdate,
} from "../adapter.ts";
export type AcpAdapterV2Flavor = Native.AcpAdapterV2Flavor<ProductAdapterProjectionLeaves>;
export type AcpAdapterV2Options = Native.AcpAdapterV2Options<ProductAdapterProjectionLeaves>;
