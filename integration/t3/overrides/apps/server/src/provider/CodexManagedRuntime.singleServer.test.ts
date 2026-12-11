import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { CodexSettings, ProviderInstanceId } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { HttpClient } from "effect/http";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as CodexInstallation from "./CodexInstallation.ts";
import * as CodexManagedTokenBroker from "./CodexManagedTokenBroker.ts";
import { makeCodexManagedRuntime } from "./CodexManagedRuntime.ts";
import * as ProviderCredentialStore from "./ProviderCredentialStore.ts";

const decodeCodexSettings = Schema.decodeSync(CodexSettings);

it.effect.each(["endpoint", "binding"] as const)(
  "maps private %s failure before installing or consuming credentials",
  (field) => {
    let tokenRequests = 0;
    let installationAttempts = 0;
    const data = new Map<string, Uint8Array>();
    const secrets = ServerSecretStore.ServerSecretStore.of({
      get: (key) => Effect.sync(() => Option.fromUndefinedOr(data.get(key))),
      set: (key, value) =>
        Effect.sync(() => {
          data.set(key, value);
        }),
      remove: () => Effect.die("No credential deletion is expected"),
      create: () => Effect.die("No credential creation is expected"),
      getOrCreateRandom: (_key, bytes) => Effect.succeed(new Uint8Array(bytes).fill(0x2a)),
    });
    return Effect.gen(function* () {
      const instanceId = ProviderInstanceId.make("codex-private-listener-failure");
      const store = yield* ProviderCredentialStore.make("codex-chatgpt", instanceId);
      yield* store.set(
        new TextEncoder().encode(
          JSON.stringify({
            clientId: "oaiapp_fixture",
            accessToken: "expired-fixture-access",
            refreshToken: "fixture-refresh",
            expiresAt: 0,
            earliestRefreshAt: null,
            scopes: ["chatgpt.tokens.use.direct"],
            subject: "fixture-user",
            email: null,
          }),
        ),
      );
      const unavailable = yield* CodexManagedTokenBroker.CodexManagedTokenBroker;
      const broker = CodexManagedTokenBroker.CodexManagedTokenBroker.of({
        ...unavailable,
        endpoint: field === "binding" ? Effect.succeed("unused-endpoint") : unavailable.endpoint,
      });
      const runtime = yield* makeCodexManagedRuntime({
        instanceId,
        enabled: true,
        environment: {},
        config: decodeCodexSettings({ setupMode: "managed" }),
      }).pipe(Effect.provideService(CodexManagedTokenBroker.CodexManagedTokenBroker, broker));
      const result = yield* Effect.result(runtime.resolve);
      expect(result._tag).toBe("Failure");
      if (result._tag === "Failure") {
        expect(result.failure._tag).toBe("ProviderSetupError");
        expect(result.failure.cause).toHaveProperty("_tag", "ManagedTokenBrokerStartError");
      }
      expect(installationAttempts).toBe(0);
      expect(tokenRequests).toBe(0);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          CodexManagedTokenBroker.layer,
          Layer.mock(CodexInstallation.CodexInstallation)({
            managedDirectory: "/fixture/unused-managed-codex",
            acquire: () =>
              Effect.sync(() => {
                installationAttempts++;
              }).pipe(
                Effect.andThen(Effect.die("Installation must not precede private IPC readiness")),
              ),
          }),
        ).pipe(
          Layer.provideMerge(ServerConfig.layerTest("/fixture", { prefix: "codex-runtime-ipc-" })),
          Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
        ),
      ),
      Effect.provideService(HostProcess.Platform, "linux"),
      Effect.provideService(HostProcess.UserId, undefined),
      Effect.provideService(ServerSecretStore.ServerSecretStore, secrets),
      Effect.provideService(
        HttpClient.HttpClient,
        HttpClient.make(() =>
          Effect.sync(() => {
            tokenRequests++;
          }).pipe(
            Effect.andThen(Effect.die("Token renewal must not precede private IPC readiness")),
          ),
        ),
      ),
      Effect.scoped,
    );
  },
);
