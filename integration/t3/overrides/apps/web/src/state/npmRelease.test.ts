import * as NodeAssert from "node:assert/strict";
import {
  ServerConfig,
  ServerNpmReleaseError,
  type ServerNpmRelease,
} from "@t3tools/contracts/single-server";
import { expect, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
const decodeServerConfig = Schema.decodeSync(ServerConfig);
import { vi } from "vite-plus/test";
import { npmReleaseAtom, npmReleaseFailureMessage } from "./npmRelease";
import { server, serverConfigAtom } from "./server";

vi.mock("./server", () => ({
  server: { npmRelease: vi.fn() },
  serverConfigAtom: Atom.make<ServerConfig | null>(null),
}));
const version = "0.0.46-nightly.20261012.3021";
const configFor = (supported: boolean) =>
  decodeServerConfig({
    environment: {
      label: "Synthetic server",
      platform: { os: "linux", arch: "x64" },
      serverVersion: version,
      capabilities: supported ? { npmReleaseLookup: true } : {},
    },
    auth: {
      policy: "unsafe-no-auth",
      bootstrapMethods: [],
      sessionMethods: [],
      sessionCookieName: "test",
    },
    cwd: "/test",
    keybindingsConfigPath: "/test/keybindings.json",
    keybindings: [],
    issues: [],
    providers: [],
    availableEditors: [],
    observability: {
      logsDirectoryPath: "/test/logs",
      localTracingEnabled: false,
      otlpTracesEnabled: false,
      otlpMetricsEnabled: false,
    },
    settings: {},
  });

it.effect("projects metadata from the current server query and follows its results", () =>
  Effect.gen(function* () {
    const query = vi.mocked(server.npmRelease).mockReset();
    const result = Atom.make(
      AsyncResult.success<ServerNpmRelease | null>({ version, databaseMigration: 42 }),
    );
    query.mockReturnValue(result);
    const registry = AtomRegistry.make();
    NodeAssert.ok(Atom.isWritable<ServerConfig | null, ServerConfig | null>(serverConfigAtom));
    registry.set(serverConfigAtom, configFor(true));
    const release = npmReleaseAtom("nightly");
    const unmount = registry.mount(release);
    try {
      expect(yield* AtomRegistry.getResult(registry, release, { suspendOnWaiting: true })).toEqual({
        version,
        databaseMigration: 42,
      });
      expect(query).toHaveBeenCalledWith({ spec: "nightly" });
      registry.set(result, AsyncResult.success({ version: "0.0.47", databaseMigration: 43 }));
      expect(yield* AtomRegistry.getResult(registry, release, { suspendOnWaiting: true })).toEqual({
        version: "0.0.47",
        databaseMigration: 43,
      });
      registry.set(result, AsyncResult.success(null));
      expect(
        yield* AtomRegistry.getResult(registry, release, { suspendOnWaiting: true }),
      ).toBeNull();
    } finally {
      unmount();
      registry.dispose();
    }
  }),
);

it.effect(
  "does not query or fetch while config is missing or unsupported and resumes after config changes",
  () =>
    Effect.gen(function* () {
      const query = vi.mocked(server.npmRelease).mockReset();
      query.mockReturnValue(Atom.make(AsyncResult.success({ version })));
      using fetch = vi
        .spyOn(globalThis, "fetch")
        .mockRejectedValue(new Error("Unexpected browser fetch"));
      const registry = AtomRegistry.make();
      NodeAssert.ok(Atom.isWritable<ServerConfig | null, ServerConfig | null>(serverConfigAtom));
      const release = npmReleaseAtom("latest");
      const unmount = registry.mount(release);
      try {
        for (const config of [null, configFor(false)]) {
          registry.set(serverConfigAtom, config);
          const error = yield* AtomRegistry.getResult(registry, release, {
            suspendOnWaiting: true,
          }).pipe(Effect.flip);
          expect(npmReleaseFailureMessage(Cause.fail(error))).toContain(
            config === null ? "Connect to this server" : "Update it before switching tracks",
          );
          expect(query).not.toHaveBeenCalled();
          expect(fetch).not.toHaveBeenCalled();
        }
        registry.set(serverConfigAtom, configFor(true));
        expect(
          yield* AtomRegistry.getResult(registry, release, { suspendOnWaiting: true }),
        ).toEqual({ version, databaseMigration: undefined });
        expect(query).toHaveBeenCalledWith({ spec: "latest" });
        expect(fetch).not.toHaveBeenCalled();
      } finally {
        unmount();
        registry.dispose();
      }
    }),
);

it.effect("retains typed RPC failures without exposing arbitrary transport diagnostics", () =>
  Effect.gen(function* () {
    const query = vi.mocked(server.npmRelease).mockReset();
    const error = new ServerNpmReleaseError({ reason: "Install npm on the server's PATH." });
    query.mockReturnValue(Atom.make(AsyncResult.fail(error)));
    const registry = AtomRegistry.make();
    NodeAssert.ok(Atom.isWritable<ServerConfig | null, ServerConfig | null>(serverConfigAtom));
    registry.set(serverConfigAtom, configFor(true));
    const release = npmReleaseAtom("0.0.46");
    const unmount = registry.mount(release);
    try {
      const failure = yield* AtomRegistry.getResult(registry, release, {
        suspendOnWaiting: true,
      }).pipe(Effect.flip);
      expect(npmReleaseFailureMessage(Cause.fail(failure))).toBe(error.message);
      expect(
        npmReleaseFailureMessage(Cause.fail(new Error("sensitive transport details"))),
      ).not.toContain("sensitive");
    } finally {
      unmount();
      registry.dispose();
    }
  }),
);
