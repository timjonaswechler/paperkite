// Context tags are runtime singletons; drivers need multiple instances.
import type {
  ProviderDriverKind,
  ResolvedProviderInstanceEnvironment,
  ProviderInstanceId,
} from "@t3tools/contracts";
import type * as Effect from "effect/Effect";
import type * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import type * as ProviderAdapter from "./ProviderAdapter.ts";
import type { ProviderDriverError } from "./errors.ts";
import type { ProviderUsageReader } from "./usage.ts";
import type { ProviderContinuationIdentity, ProviderInstance } from "./ProviderInstance.ts";
export type {
  ProviderContinuationIdentity,
  ProviderInstance,
  ProviderWorkspaceSnapshot,
} from "./ProviderInstance.ts";

export interface ProviderDriverMetadata {
  readonly displayName: string;
  /** Defaults to true; false rejects multiple instances of a global resource. */
  readonly supportsMultipleInstances?: boolean;
  readonly hasDefaultInstance?: boolean;
}

export function defaultProviderContinuationIdentity(input: {
  readonly driverKind: ProviderDriverKind;
  readonly instanceId: ProviderInstanceId;
}): ProviderContinuationIdentity {
  return {
    driverKind: input.driverKind,
    continuationKey: `${input.driverKind}:instance:${input.instanceId}`,
  };
}

export interface ProviderDriverCreateInput<Config> {
  readonly instanceId: ProviderInstanceId;
  readonly displayName: string | undefined;
  readonly accentColor?: string | undefined;
  readonly environment: ResolvedProviderInstanceEnvironment;
  readonly enabled: boolean;
  readonly config: Config;
}

/** create calls with different instanceId/config must share no mutable state. */
export interface ProviderDriver<
  Config,
  R = never,
  UsageR = never,
  Protocol extends ProviderAdapter.ProviderAdapterV2Protocol =
    ProviderAdapter.ProviderAdapterV2NativeProtocol,
> {
  readonly driverKind: ProviderDriverKind;
  readonly metadata: ProviderDriverMetadata;
  // Codec keeps DecodingServices = never; Schema would widen it through AnyProviderDriver.
  readonly configSchema: Schema.Codec<Config, unknown>;
  readonly defaultConfig: () => Config;
  /** Failures become unavailable snapshots; never throw defects. */
  readonly create: (
    input: ProviderDriverCreateInput<Config>,
  ) => Effect.Effect<ProviderInstance<Protocol>, ProviderDriverError, R | Scope.Scope>;
  readonly usage?: ProviderUsageReader<Config, UsageR>;
}

export type AnyProviderDriver<
  R = never,
  UsageR = unknown,
  Protocol extends ProviderAdapter.ProviderAdapterV2Protocol =
    ProviderAdapter.ProviderAdapterV2NativeProtocol,
> = ProviderDriver<any, R, UsageR, Protocol>;

export type ProviderUsageReaderEnv<Driver> =
  Driver extends ProviderDriver<any, any, infer UsageR, infer _Protocol> ? UsageR : never;
