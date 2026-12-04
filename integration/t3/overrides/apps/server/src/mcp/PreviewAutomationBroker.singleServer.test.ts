import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import { ProviderInstanceId, ThreadId } from "@t3tools/contracts/single-server";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as McpInvocationContext from "./McpInvocationContext.ts";
import * as PreviewAutomationBroker from "./PreviewAutomationBroker.ts";

const scope = (session: string): McpInvocationContext.McpThreadInvocationScope => ({
  thread: {
    threadId: ThreadId.make("same-thread"),
    providerSessionId: session,
    providerInstanceId: ProviderInstanceId.make("test-provider"),
  },
  requestNamespace: session,
  client: undefined,
  capabilities: new Set(["preview"]),
  issuedAt: 1,
});

it.effect(
  "pins each credential's preview host without server identities and reports ID-free failures",
  () =>
    Effect.gen(function* () {
      const broker = yield* PreviewAutomationBroker.PreviewAutomationBroker;
      const caller = scope("provider-session-a");
      const missing = yield* broker
        .invoke<{ readonly clientId: string }>({ scope: caller, operation: "status", input: {} })
        .pipe(Effect.flip);
      expect(missing._tag).toBe("PreviewAutomationNoAvailableHostError");
      expect(missing).not.toHaveProperty("environmentId");
      expect(missing.message).not.toContain("environment");

      const connect = Effect.fn("test.connectPreviewHost")(function* (clientId: string) {
        const ready = yield* Deferred.make<void>();
        const events = yield* broker.connect({ clientId }, { preferred: true });
        yield* events.pipe(
          Stream.runForEach((event) =>
            event.type === "connected"
              ? Deferred.succeed(ready, undefined)
              : broker.respond({
                  clientId,
                  connectionId: event.connectionId,
                  requestId: event.request.requestId,
                  ok: true,
                  result: { clientId },
                }),
          ),
          Effect.forkScoped,
        );
        yield* Deferred.await(ready);
      });
      yield* connect("first-host");
      expect(yield* broker.invoke({ scope: caller, operation: "status", input: {} })).toEqual({
        clientId: "first-host",
      });
      yield* connect("newer-host");
      expect(yield* broker.invoke({ scope: caller, operation: "status", input: {} })).toEqual({
        clientId: "first-host",
      });
      expect(
        yield* broker.invoke({
          scope: scope("provider-session-b"),
          operation: "status",
          input: {},
        }),
      ).toEqual({ clientId: "newer-host" });
    }).pipe(Effect.provide(PreviewAutomationBroker.layer.pipe(Layer.provide(NodeCrypto.layer)))),
);
