import type * as Native from "../ProviderInstance.ts";
import type { ProviderAdapterV2Protocol } from "./ProviderAdapter.ts";

export type {
  ProviderContinuationIdentity,
  ProviderWorkspaceSnapshot,
} from "../ProviderInstance.ts";
export type ProviderInstance = Native.ProviderInstance<ProviderAdapterV2Protocol>;
