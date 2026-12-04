import { assert, describe, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import * as NativeSessions from "@t3tools/provider-core/server/McpProviderSessions";
import type { McpProviderSessionConfig as NativeConfig } from "@t3tools/provider-core/server/mcpSession";
import * as ProductSessions from "@t3tools/provider-core/server/single-server/McpProviderSessions";
import type { McpProviderSessionConfig as ProductConfig } from "@t3tools/provider-core/server/single-server/mcpSession";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { mcpCacheLifecycle } from "./ProviderSessionManager.ts";

const threadId = ThreadId.make("thread:cache-lifecycle");
const nativeConfig: NativeConfig = {
  environmentId: EnvironmentId.make("environment:cache-lifecycle-native"),
  threadId,
  providerSessionId: "native-owner",
  providerInstanceId: ProviderInstanceId.make("cache-native"),
  endpoint: "http://127.0.0.1:1/native-mcp",
  authorizationHeader: "Bearer native-fixture",
  browserToolsAvailable: true,
  capabilities: new Set(["orchestration", "preview"]),
  agentDeviceEnvironment: { PATH: "/fixture/native-bin", PATH_SEPARATOR: ":" },
  hasPendingWake: Effect.succeed(true),
};
const productConfig: ProductConfig = {
  threadId,
  providerSessionId: "product-owner",
  providerInstanceId: ProviderInstanceId.make("cache-product"),
  endpoint: "http://127.0.0.1:1/product-mcp",
  authorizationHeader: "Bearer product-fixture",
  browserToolsAvailable: false,
  capabilities: new Set(["orchestration"]),
};

describe("selected MCP cache lifecycle", () => {
  it.effect("reads the live Native owner without narrowing its full cached Config", () =>
    Effect.gen(function* () {
      const sessions = yield* NativeSessions.McpProviderSessions;
      yield* sessions.set(nativeConfig);
      const lifecycle = yield* mcpCacheLifecycle(NativeSessions.McpProviderSessions);

      assert.strictEqual(yield* lifecycle.readOwner(threadId), "native-owner");
      assert.deepEqual(yield* sessions.read(threadId), nativeConfig);
      const replacement = { ...nativeConfig, providerSessionId: "native-replacement" };
      yield* sessions.set(replacement);
      assert.strictEqual(yield* lifecycle.readOwner(threadId), "native-replacement");
      assert.deepEqual(yield* sessions.read(threadId), replacement);

      yield* lifecycle.clear(threadId);
      assert.strictEqual(yield* sessions.read(threadId), undefined);
      assert.strictEqual(yield* lifecycle.readOwner(threadId), undefined);
    }).pipe(Effect.provide(NativeSessions.layer)),
  );

  it.effect("uses the actual ID-free Product cache without acquiring the Native tag", () =>
    Effect.gen(function* () {
      const sessions = yield* ProductSessions.McpProviderSessions;
      const lifecycle = yield* mcpCacheLifecycle(ProductSessions.McpProviderSessions);
      assert.strictEqual(yield* lifecycle.readOwner(threadId), undefined);

      yield* sessions.set(productConfig);
      assert.strictEqual(yield* lifecycle.readOwner(threadId), "product-owner");
      assert.deepEqual(yield* sessions.read(threadId), productConfig);
      yield* lifecycle.clear(threadId);
      assert.strictEqual(yield* sessions.read(threadId), undefined);
    }).pipe(Effect.provide(ProductSessions.layer)),
  );

  it.effect("clears only the selected profile when both caches hold the same thread", () =>
    Effect.gen(function* () {
      const native = yield* NativeSessions.McpProviderSessions;
      const product = yield* ProductSessions.McpProviderSessions;
      yield* native.set(nativeConfig);
      yield* product.set(productConfig);
      const nativeLifecycle = yield* mcpCacheLifecycle(NativeSessions.McpProviderSessions);
      const productLifecycle = yield* mcpCacheLifecycle(ProductSessions.McpProviderSessions);

      yield* nativeLifecycle.clear(threadId);
      assert.strictEqual(yield* native.read(threadId), undefined);
      assert.deepEqual(yield* product.read(threadId), productConfig);
      assert.strictEqual(yield* productLifecycle.readOwner(threadId), "product-owner");

      const replacement = { ...nativeConfig, providerSessionId: "native-survivor" };
      yield* native.set(replacement);
      yield* productLifecycle.clear(threadId);
      assert.strictEqual(yield* product.read(threadId), undefined);
      assert.deepEqual(yield* native.read(threadId), replacement);
      assert.strictEqual(yield* nativeLifecycle.readOwner(threadId), "native-survivor");
    }).pipe(Effect.provide(Layer.merge(NativeSessions.layer, ProductSessions.layer))),
  );
});
