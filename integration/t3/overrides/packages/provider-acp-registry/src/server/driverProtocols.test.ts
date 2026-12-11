import { assert, describe, expectTypeOf, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import type { ProviderInstanceId } from "@t3tools/contracts";
import {
  AcpRegistryDriver,
  AcpRegistryAdapterV2Driver,
  makeAcpRegistryDriver,
  type AcpRegistryDriverEnv,
} from "@t3tools/provider-acp-registry/server";
import type { AcpRegistrySettings } from "@t3tools/provider-acp-registry/settings";
import type {
  ProviderInstance as NativeInstance,
  ProviderDriver as NativeDriver,
  ProviderUsageReaderEnv,
} from "@t3tools/provider-core/server/driver";
import type * as Path from "effect/Path";
import type { ProviderAdapterV2Service as NativeAdapterService } from "@t3tools/provider-core/server/ProviderAdapter";
import type { ProviderInstanceRegistryService as NativeRegistry } from "@t3tools/provider-core/server/ProviderInstanceRegistry";
import type {
  ProviderDriver as ProductDriver,
  ProviderInstance as ProductInstance,
} from "@t3tools/provider-core/server/single-server/driver";
import type { ProviderAdapterDriver as ProductAdapterDriver } from "@t3tools/provider-core/server/single-server/adapterDriver";
import type { ProviderAdapterV2Service as ProductAdapterService } from "@t3tools/provider-core/server/single-server/ProviderAdapter";
import type { ProviderInstanceRegistryService as ProductRegistry } from "@t3tools/provider-core/server/single-server/ProviderInstanceRegistry";

// Compile these against actual factory/registry ports without constructing a provider session.
const productFactory = <R>(adapter: ProductAdapterDriver<AcpRegistrySettings, R>) => {
  const driver: ProductDriver<AcpRegistrySettings, AcpRegistryDriverEnv | R> =
    makeAcpRegistryDriver(adapter);
  return driver;
};
const productLookup = (registry: ProductRegistry, instanceId: ProviderInstanceId) => {
  const adapter: Effect.Effect<ProductAdapterService | undefined> = registry
    .getInstance(instanceId)
    .pipe(Effect.map((instance) => instance?.orchestrationAdapter));
  return adapter;
};
const nativeLookup = (registry: NativeRegistry, instanceId: ProviderInstanceId) => {
  const adapter: Effect.Effect<NativeAdapterService | undefined> = registry
    .getInstance(instanceId)
    .pipe(Effect.map((instance) => instance?.orchestrationAdapter));
  return adapter;
};

describe("provider driver protocol ports", () => {
  it("keeps the real Native ACP Registry default while exposing its selected adapter factory", () => {
    const selected = makeAcpRegistryDriver(AcpRegistryAdapterV2Driver);
    assert.equal(selected.driverKind, AcpRegistryDriver.driverKind);
    assert.equal(selected.configSchema, AcpRegistryDriver.configSchema);
    assert.deepEqual(selected.defaultConfig(), AcpRegistryDriver.defaultConfig());
    assert.deepEqual(selected.metadata, {
      displayName: "ACP Registry",
      supportsMultipleInstances: true,
      hasDefaultInstance: false,
    });
    expectTypeOf(selected).toEqualTypeOf<typeof AcpRegistryDriver>();
  });

  it("does not erase the Native/product distinction at driver, instance or registry ports", () => {
    expectTypeOf<NativeInstance["orchestrationAdapter"]>().toEqualTypeOf<NativeAdapterService>();
    expectTypeOf<ProductInstance["orchestrationAdapter"]>().toEqualTypeOf<ProductAdapterService>();
    expectTypeOf<NativeInstance extends ProductInstance ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<ProductInstance extends NativeInstance ? true : false>().toEqualTypeOf<false>();
    expectTypeOf<
      ProviderUsageReaderEnv<NativeDriver<AcpRegistrySettings, never, Path.Path>>
    >().toEqualTypeOf<Path.Path>();
    expectTypeOf<
      ProviderUsageReaderEnv<ProductDriver<AcpRegistrySettings, never, Path.Path>>
    >().toEqualTypeOf<Path.Path>();
    expectTypeOf(productFactory).toBeFunction();
    expectTypeOf(productLookup).returns.toEqualTypeOf<
      Effect.Effect<ProductAdapterService | undefined>
    >();
    expectTypeOf(nativeLookup).returns.toEqualTypeOf<
      Effect.Effect<NativeAdapterService | undefined>
    >();
  });
});
