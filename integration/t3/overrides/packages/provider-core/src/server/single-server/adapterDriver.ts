import type * as Native from "../adapterDriver.ts";
import type { ProviderAdapterV2Protocol } from "./ProviderAdapter.ts";

export { ProviderAdapterDriverCreateError } from "../adapterDriver.ts";
export type { ProviderAdapterDriverCreateInput } from "../adapterDriver.ts";
export type ProviderAdapterDriver<Config, R = never> = Native.ProviderAdapterDriver<
  Config,
  R,
  ProviderAdapterV2Protocol
>;
export type AnyProviderAdapterDriver<R = never> = Native.AnyProviderAdapterDriver<
  R,
  ProviderAdapterV2Protocol
>;
