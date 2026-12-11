import type * as Native from "../ProviderInstanceRegistry.ts";
import type { ProviderAdapterV2Protocol } from "./ProviderAdapter.ts";

export type ProviderInstanceRegistryService =
  Native.ProviderInstanceRegistryService<ProviderAdapterV2Protocol>;
