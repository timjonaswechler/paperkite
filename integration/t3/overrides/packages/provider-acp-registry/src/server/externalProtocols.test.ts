import type { McpProviderSessionConfig as ProductMcpProviderSessionConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import type * as ProductMcpProviderSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import { makeAcpRegistryAdapterV2 } from "@t3tools/provider-acp-registry/testing";
import type { ProductAdapterProjectionLeaves } from "@t3tools/provider-core/server/single-server/adapterProtocol";
import { productAcpAdapterProtocol } from "@t3tools/provider-acp/server/single-server/adapter";
import { assert, it } from "@effect/vitest";
import { expectTypeOf } from "vite-plus/test";
import type * as Effect from "effect/Effect";
import type * as NativeAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import type * as ProductAdapter from "@t3tools/provider-core/server/single-server/ProviderAdapter";
import { AcpRegistryDriver as NativeDriver } from "./driver.ts";
import { AcpRegistryDriver as ProductDriver } from "./single-server/driver.ts";

function publicFactoryResults(options: Parameters<typeof makeAcpRegistryAdapterV2>[0]) {
  return {
    native: makeAcpRegistryAdapterV2(options),
    product: makeAcpRegistryAdapterV2<
      ProductAdapterProjectionLeaves,
      ProductMcpProviderSessionConfig,
      ProductMcpProviderSessions.McpProviderSessions
    >(options, productAcpAdapterProtocol),
  };
}
type PublicFactoryResults = ReturnType<typeof publicFactoryResults>;

type NativeInstance = Effect.Success<ReturnType<typeof NativeDriver.create>>;
type ProductInstance = Effect.Success<ReturnType<typeof ProductDriver.create>>;

// These assertions consume each actual driver: a Native alias or union fallback fails.
it("AcpRegistry preserves the Native SDK and produces only the product adapter protocol", () => {
  expectTypeOf<
    Effect.Success<PublicFactoryResults["native"]>
  >().toEqualTypeOf<NativeAdapter.ProviderAdapterV2Service>();
  expectTypeOf<
    Effect.Success<ReturnType<typeof makeAcpRegistryAdapterV2>>
  >().toEqualTypeOf<NativeAdapter.ProviderAdapterV2Service>();
  expectTypeOf<
    Effect.Success<PublicFactoryResults["product"]>
  >().toMatchTypeOf<ProductAdapter.ProviderAdapterV2Service>();
  expectTypeOf<
    Effect.Success<PublicFactoryResults["product"]>
  >().not.toMatchTypeOf<NativeAdapter.ProviderAdapterV2Service>();
  expectTypeOf<
    NativeInstance["orchestrationAdapter"]
  >().toEqualTypeOf<NativeAdapter.ProviderAdapterV2Service>();
  expectTypeOf<
    ProductInstance["orchestrationAdapter"]
  >().toMatchTypeOf<ProductAdapter.ProviderAdapterV2Service>();
  expectTypeOf<
    ProductInstance["orchestrationAdapter"]
  >().not.toMatchTypeOf<NativeAdapter.ProviderAdapterV2Service>();
});

it("AcpRegistry retains its configuration instead of substituting or disabling the engine", () => {
  assert.deepEqual(ProductDriver.metadata, NativeDriver.metadata);
  assert.strictEqual(ProductDriver.configSchema, NativeDriver.configSchema);
  assert.deepEqual(ProductDriver.defaultConfig(), NativeDriver.defaultConfig());
  assert.isFalse(Object.is(ProductDriver.create, NativeDriver.create));
});
