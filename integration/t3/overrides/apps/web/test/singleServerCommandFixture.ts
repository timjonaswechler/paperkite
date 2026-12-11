import {
  CurrentServerSource,
  ServerConnection,
  layer,
} from "@t3tools/client-runtime/single-server/connection";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import type {
  RpcUnaryTag,
  RpcInput,
  RpcSuccess,
  RpcFailure,
} from "@t3tools/client-runtime/single-server/rpc";
import { SessionOwner } from "@t3tools/client-runtime/single-server/connection";
import * as SecureRandom from "effect/crypto/SecureRandom";
import {
  RpcSessionFactory,
  type ProtocolClient,
  type RpcSession,
} from "@t3tools/client-runtime/single-server/session";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { AtomRegistry } from "effect/reactivity";

/** Real single-server connection; only the external RPC transport is synthetic. */
export async function singleServerCommandFixture(
  client: Partial<{
    [Tag in RpcUnaryTag]: (input: RpcInput<Tag>) => Effect.Effect<RpcSuccess<Tag>, RpcFailure<Tag>>;
  }>,
) {
  const scope = Scope.makeUnsafe();
  const registry = AtomRegistry.make();
  const phase = (server: ServerConnection["Service"], value: string) =>
    SubscriptionRef.changes(server.state).pipe(
      Stream.filter((state) => state.phase === value),
      Stream.runHead,
    );
  try {
    const context = await Effect.runPromise(
      Layer.build(
        Layer.merge(
          NodeCrypto.layerSecureRandom,
          layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                Layer.succeed(CurrentServerSource, {
                  load: Effect.succeed({
                    httpUrl: "http://fixture.test",
                    socketUrl: "ws://fixture.test/ws",
                    label: "Fixture",
                  }),
                }),
                Layer.succeed(RpcSessionFactory, {
                  connect: () =>
                    Effect.succeed<RpcSession>({
                      client: client as ProtocolClient,
                      initialConfig: Effect.never,
                      subscribeServerConfig: () => Stream.never,
                      ready: Effect.void,
                      probe: Effect.void,
                      inboundFrames: Effect.succeed(0),
                      closed: Effect.never,
                    }),
                }),
              ),
            ),
          ),
        ),
      ).pipe(Scope.provide(scope)),
    );
    const server = Context.get(context, ServerConnection);
    await Effect.runPromise(phase(server, "connected"));
    return {
      registry,
      server,
      run: <A, E>(effect: Effect.Effect<A, E, SessionOwner | SecureRandom.SecureRandom>) =>
        server
          .run(effect)
          .pipe(
            Effect.provideService(
              SecureRandom.SecureRandom,
              Context.get(context, SecureRandom.SecureRandom),
            ),
          ),
      connected: () => Effect.runSync(SubscriptionRef.get(server.state)).phase === "connected",
      async disconnect() {
        await Effect.runPromise(server.disconnect);
        await Effect.runPromise(phase(server, "available"));
      },
      async connect() {
        await Effect.runPromise(server.connect);
        await Effect.runPromise(phase(server, "connected"));
      },
      async [Symbol.asyncDispose]() {
        registry.dispose();
        await Effect.runPromise(Scope.close(scope, Exit.void));
      },
    };
  } catch (error) {
    registry.dispose();
    await Effect.runPromise(Scope.close(scope, Exit.void));
    throw error;
  }
}
