import type { ProviderInstanceId, ServerProvider } from "@t3tools/contracts";
import type * as Effect from "effect/Effect";
import type * as PubSub from "effect/PubSub";
import type * as Scope from "effect/Scope";
import type * as Stream from "effect/Stream";
import type {
  ProviderAdapterV2Protocol,
  ProviderAdapterV2NativeProtocol,
} from "./ProviderAdapter.ts";
import type { ProviderInstance } from "./ProviderInstance.ts";

export interface ProviderInstanceRegistryService<
  Protocol extends ProviderAdapterV2Protocol = ProviderAdapterV2NativeProtocol,
> {
  readonly getInstance: (
    instanceId: ProviderInstanceId,
  ) => Effect.Effect<ProviderInstance<Protocol> | undefined>;
  readonly listInstances: Effect.Effect<ReadonlyArray<ProviderInstance<Protocol>>>;
  readonly listUnavailable: Effect.Effect<ReadonlyArray<ServerProvider>>;
  readonly streamChanges: Stream.Stream<void>;
  readonly subscribeChanges: Effect.Effect<PubSub.Subscription<void>, never, Scope.Scope>;
}
