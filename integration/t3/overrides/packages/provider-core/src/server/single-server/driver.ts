import type * as Native from "../driver.ts";
import type { ProviderAdapterV2Protocol } from "./ProviderAdapter.ts";

export { defaultProviderContinuationIdentity } from "../driver.ts";
export type {
  ProviderDriverMetadata,
  ProviderDriverCreateInput,
  ProviderUsageReaderEnv,
} from "../driver.ts";
export type {
  ProviderInstance,
  ProviderContinuationIdentity,
  ProviderWorkspaceSnapshot,
} from "./ProviderInstance.ts";
export type ProviderDriver<Config, R = never, UsageR = never> = Native.ProviderDriver<
  Config,
  R,
  UsageR,
  ProviderAdapterV2Protocol
>;
export type AnyProviderDriver<R = never, UsageR = unknown> = Native.AnyProviderDriver<
  R,
  UsageR,
  ProviderAdapterV2Protocol
>;
