import { WS_METHODS } from "@t3tools/contracts";
import type { ServerConfig, ServerLifecycleWelcomePayload } from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { AsyncResult, Atom } from "effect/reactivity";
import {
  applyServerConfigProjection,
  reuseUnchanged,
  withoutEnvironmentThemes,
  type ServerConfigProjection as Projection,
} from "../../core/serverConfigProjection.ts";
import { runCachePersistence } from "../../state/cachePersistence.ts";
import { ServerConnection, SessionOwner } from "../connection.ts";
import { ServerCacheStore } from "../platform/persistence.ts";
import { subscribe, subscribeDynamicWithSession, type RpcSession } from "../rpc.ts";
import { createRpcCommand, followStream } from "./runtime.ts";
export type ServerConfigProjection = Projection<ServerConfig>;
const makeServerConfigState = Effect.fn("ServerConfigState.make")(function* () {
  const cache = yield* ServerCacheStore;
  const cached = yield* cache
    .loadServerConfig()
    .pipe(Effect.orElseSucceed(() => Option.none<ServerConfig>()));
  const state = yield* SubscriptionRef.make<Option.Option<ServerConfigProjection>>(
    Option.map(cached, (config) => {
      const value = withoutEnvironmentThemes(config);
      return {
        config: value,
        latestEvent: { version: 1, type: "snapshot", config: value },
        source: "cache",
      };
    }),
  );
  const writes = yield* Queue.sliding<ServerConfig>(1);
  const pending = yield* Ref.make(Option.none<ServerConfig>());
  let saved: ServerConfig | undefined;
  const persist = Effect.fn("ServerConfigState.persist")((config: ServerConfig) =>
    Effect.gen(function* () {
      const {
        environmentThemes: _themes,
        usageLimitSources: _sources,
        lastEventLoopStall: _stall,
        serverTime: _time,
        ...cacheable
      } = config;
      const value = reuseUnchanged(saved, cacheable);
      if (value === saved) return;
      yield* cache.saveServerConfig(value);
      saved = value;
      yield* Ref.update(pending, (current) =>
        Option.isSome(current) && current.value === config ? Option.none() : current,
      );
    }).pipe(
      Effect.catch((error) =>
        Effect.logWarning("Could not persist server configuration.", { error: error.message }),
      ),
    ),
  );
  yield* Effect.addFinalizer(() =>
    Ref.get(pending).pipe(
      Effect.flatMap(Option.match({ onNone: () => Effect.void, onSome: persist })),
    ),
  );
  yield* runCachePersistence(writes, persist).pipe(Effect.forkScoped);
  yield* subscribe(WS_METHODS.subscribeServerConfig, {
    providerCatalogDigests: true,
    providerCatalogsOnDemand: true,
    providerStatusDeltas: true,
  }).pipe(
    Stream.runForEach((event) =>
      Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(state);
        const next = applyServerConfigProjection(current, event);
        if (Option.isNone(next)) return;
        yield* Ref.set(pending, Option.some(next.value.config));
        yield* SubscriptionRef.set(state, next);
        yield* Queue.offer(writes, next.value.config);
      }),
    ),
    Effect.forkScoped,
  );
  return state;
});
export function createServerAtoms<R, E>(
  runtime: Atom.AtomRuntime<ServerConnection | ServerCacheStore | R, E>,
) {
  const configAtom = runtime.atom(
    followStream(Stream.unwrap(makeServerConfigState().pipe(Effect.map(SubscriptionRef.changes)))),
    { initialValue: Option.none<ServerConfigProjection>() },
  );
  const configProjectionAtom = Atom.make((get) =>
    Option.getOrNull(
      AsyncResult.getOrElse(get(configAtom), () => Option.none<ServerConfigProjection>()),
    ),
  );
  const configValueAtom = Atom.make((get) => get(configProjectionAtom)?.config ?? null);
  const providersAtom = Atom.make((get) => get(configValueAtom)?.providers ?? EMPTY_PROVIDERS);
  const settingsAtom = Atom.make((get) => get(configValueAtom)?.settings ?? null);
  const environmentAtom = Atom.make((get) => get(configValueAtom)?.environment ?? null);
  const keybindingsAtom = Atom.make((get) => get(configValueAtom)?.keybindings ?? null);
  const configEventAtom = Atom.make((get) => get(configProjectionAtom)?.latestEvent ?? null);
  const environmentThemesAtom = Atom.make((get) => get(configValueAtom)?.environmentThemes);
  const welcomeState = runtime.atom(
    followStream(
      Stream.unwrap(
        Effect.gen(function* () {
          const owner = yield* SessionOwner;
          // Tag the event at the subscription boundary so buffered events cannot impersonate a replacement session.
          const events = subscribeDynamicWithSession(WS_METHODS.subscribeServerLifecycle, () =>
            Effect.succeed({}),
          );
          return events.pipe(
            Stream.filter(([, event]) => event.type === "welcome"),
            Stream.mapEffect(([session, event]) =>
              SubscriptionRef.get(owner.session).pipe(
                Effect.map((current) =>
                  event.type === "welcome" && Option.isSome(current) && current.value === session
                    ? { session, welcome: event.payload }
                    : null,
                ),
              ),
            ),
          );
        }),
      ),
    ),
  );
  const sessionAtom = runtime.atom(
    Stream.unwrap(
      ServerConnection.pipe(
        Effect.map((connection) => SubscriptionRef.changes(connection.session)),
      ),
    ),
  );
  const welcomeAtom = Atom.make((get): ServerLifecycleWelcomePayload | null => {
    const value = AsyncResult.getOrElse(get(welcomeState), () => null);
    const session = AsyncResult.getOrElse(get(sessionAtom), () => Option.none<RpcSession>());
    return value !== null && Option.isSome(session) && value.session === session.value
      ? value.welcome
      : null;
  });
  const updateSettings = createRpcCommand(runtime, {
    label: "server:update-settings",
    tag: WS_METHODS.serverUpdateSettings,
  });
  return {
    configAtom,
    configProjectionAtom,
    configValueAtom,
    providersAtom,
    settingsAtom,
    environmentAtom,
    keybindingsAtom,
    configEventAtom,
    environmentThemesAtom,
    welcomeAtom,
    updateSettings,
    mutateProviderInstance: updateSettings,
  };
}
const EMPTY_PROVIDERS: ServerConfig["providers"] = [];
