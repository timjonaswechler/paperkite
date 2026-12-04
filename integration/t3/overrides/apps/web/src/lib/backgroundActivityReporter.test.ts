import { expect, it } from "@effect/vitest";
import {
  ServerConnection,
  SessionOwner,
  type ConnectionState,
  type NetworkStatus,
  type PreparedConnection,
} from "@t3tools/client-runtime/single-server/connection";
import type { RpcSession } from "@t3tools/client-runtime/single-server/rpc";
import { WS_METHODS } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as TestClock from "effect/testing/TestClock";
import { vi } from "vite-plus/test";
import {
  layer,
  observeBackgroundActivitySubscription,
  retainedBackgroundScopes,
} from "./backgroundActivityReporter";

it.effect.each([true, false])(
  "continues singleton reporting after an interrupted or stalled report (%s)",
  (interruptFirst) =>
    Effect.gen(function* () {
      const calls = yield* setupReporter(interruptFirst);
      yield* TestClock.adjust("1 second");
      expect(calls()).toBe(1);
      yield* TestClock.adjust("25 seconds");
      expect(calls()).toBe(2);
    }).pipe(Effect.scoped),
);

const setupReporter = (interruptFirst: boolean) =>
  Effect.gen(function* () {
    const events = new EventTarget();
    const listeners = {
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    };
    vi.stubGlobal("window", {
      ...listeners,
      localStorage: { getItem: () => "test-client", setItem: () => {} },
    });
    vi.stubGlobal("document", { ...listeners, visibilityState: "visible", hasFocus: () => true });
    yield* Effect.addFinalizer(() => Effect.sync(() => vi.unstubAllGlobals()));
    const state = yield* SubscriptionRef.make<ConnectionState>({
      desired: true,
      network: "online",
      phase: "connected",
      stage: null,
      attempt: 0,
      generation: 1,
      lastFailure: null,
      retryAt: null,
    });
    const session = yield* SubscriptionRef.make(Option.none<RpcSession>());
    const prepared = yield* SubscriptionRef.make(Option.none<PreparedConnection>());
    const networkStatus = yield* SubscriptionRef.make<NetworkStatus>("online");
    const owner = SessionOwner.of({ state, session, prepared });
    let calls = 0;
    const server = ServerConnection.of({
      ...owner,
      networkStatus,
      connect: Effect.void,
      disconnect: Effect.void,
      retryNow: () => Effect.void,
      run: () => {
        calls += 1;
        return interruptFirst && calls === 1 ? Effect.failCause(Cause.interrupt()) : Effect.never;
      },
      runStream: (stream) => Stream.provideService(stream, SessionOwner, owner),
    });
    yield* Layer.build(layer.pipe(Layer.provide(Layer.succeed(ServerConnection, server))));
    return () => calls;
  });

it.effect("retains one singleton diagnostics lease until its final subscriber releases it", () =>
  Effect.gen(function* () {
    const first = yield* observeBackgroundActivitySubscription({
      method: WS_METHODS.subscribeResourceTelemetry,
      input: {},
    });
    const second = yield* observeBackgroundActivitySubscription({
      method: WS_METHODS.subscribeResourceTelemetry,
      input: {},
    });
    expect(retainedBackgroundScopes()).toEqual([{ type: "diagnostics" }]);
    yield* first;
    expect(retainedBackgroundScopes()).toEqual([{ type: "diagnostics" }]);
    yield* second;
    expect(retainedBackgroundScopes()).toEqual([]);
  }),
);
