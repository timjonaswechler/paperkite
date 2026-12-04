import { it } from "@effect/vitest";
import { expectTypeOf } from "vite-plus/test";
import type * as Effect from "effect/Effect";
import type * as NativeAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import type * as ProductAdapter from "@t3tools/provider-core/server/single-server/ProviderAdapter";
import type * as Native from "./adapter.ts";
import type * as Product from "./single-server/adapter.ts";

type NativeService = Effect.Success<ReturnType<typeof Native.makeAcpAdapterV2>>;
type ProductService = Effect.Success<ReturnType<typeof Product.makeAcpAdapterV2>>;
type NativeFlavorInput = Parameters<NonNullable<Native.AcpAdapterV2Flavor["rewriteUserText"]>>[1];
type ProductFlavorInput = Parameters<NonNullable<Product.AcpAdapterV2Flavor["rewriteUserText"]>>[1];

it("the real ACP engine specializes both its service and flavor without changing its runtime port", () => {
  expectTypeOf<NativeService>().toEqualTypeOf<NativeAdapter.ProviderAdapterV2Service>();
  expectTypeOf<ProductService>().toMatchTypeOf<ProductAdapter.ProviderAdapterV2Service>();
  expectTypeOf<ProductService>().not.toMatchTypeOf<NativeAdapter.ProviderAdapterV2Service>();
  expectTypeOf<NativeFlavorInput>().toMatchTypeOf<NativeAdapter.ProviderAdapterV2TurnInput>();
  expectTypeOf<ProductFlavorInput>().toMatchTypeOf<ProductAdapter.ProviderAdapterV2TurnInput>();
  expectTypeOf<ProductFlavorInput["appThread"]["workflowRun"]>().toEqualTypeOf<
    ProductAdapter.ProviderAdapterV2TurnInput["appThread"]["workflowRun"]
  >();
  expectTypeOf<Product.AcpAdapterV2RuntimeInput>().toEqualTypeOf<Native.AcpAdapterV2RuntimeInput>();
  expectTypeOf<Product.AcpAdapterV2ExtensionContext>().toEqualTypeOf<Native.AcpAdapterV2ExtensionContext>();
});
