import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import { resolveServerConfig } from "../../cli/config.ts";
import * as ServerConfig from "../../config.ts";
import * as ProductStorage from "./ProductStorage.ts";
import * as Runtime from "./Runtime.ts";

it.effect(
  "selects fresh product storage before configuration probes or loads any persisted files",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.realPath(yield* fs.makeTempDirectoryScoped());
      const native = yield* ServerConfig.deriveServerPaths(baseDir, undefined);
      const fresh = yield* ProductStorage.derivePaths(baseDir, undefined);
      yield* fs.makeDirectory(native.stateDir, { recursive: true });
      yield* fs.makeDirectory(native.secretsDir, { recursive: true });
      yield* fs.makeDirectory(`${baseDir}/caches`, { recursive: true });
      const originals = new Map([
        [native.dbPath, "not-a-database-do-not-open"],
        [native.settingsPath, '{"oldSettings":"do-not-read"}'],
        [`${baseDir}/caches/codex-local-probe.json`, "do-not-read-provider-cache"],
        [`${baseDir}/usage-host-id`, "do-not-read-old-usage-key"],
        [native.environmentIdPath, "do-not-read-identity"],
        [`${native.environmentIdPath}.recovery`, "do-not-read-recovery"],
        [`${native.secretsDir}/codex-oauth-host-binding-v1`, "do-not-read-credential"],
      ]);
      for (const [path, value] of originals) yield* fs.writeFileString(path, value);
      const touched: string[] = [];
      const read = (path: string) =>
        Effect.sync(() => {
          touched.push(path);
        });
      const watched = FileSystem.FileSystem.of({
        ...fs,
        exists: (path) => read(path).pipe(Effect.andThen(fs.exists(path))),
        readFileString: (path, encoding) =>
          read(path).pipe(Effect.andThen(fs.readFileString(path, encoding))),
      });
      const config = yield* resolveServerConfig(
        {
          baseDir: Option.some(baseDir),
          cwd: Option.some(baseDir),
          mode: Option.some("web"),
          port: Option.some(43123),
          host: Option.some("127.0.0.1"),
          devUrl: Option.none(),
          noBrowser: Option.none(),
          bootstrapFd: Option.none(),
          autoBootstrapProjectFromCwd: Option.none(),
          logWebSocketEvents: Option.none(),
          tailscaleServeEnabled: Option.none(),
          tailscaleServePort: Option.none(),
          lan: Option.none(),
        },
        Option.none(),
        { startupPresentation: "headless" },
      ).pipe(
        Effect.provideService(FileSystem.FileSystem, watched),
        Effect.provideService(Runtime.Profile, Runtime.status("proof")),
        Effect.provideService(HostProcess.Environment, {}),
        Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({}))),
      );
      expect(config.baseDir).toBe(yield* ProductStorage.baseDirectory(baseDir));
      expect(config.baseDir).not.toBe(baseDir);
      expect(config.providerStatusCacheDir).toBe(path.join(config.baseDir, "caches"));
      expect(config.dbPath).toBe(fresh.dbPath);
      expect(config.settingsPath).toBe(fresh.settingsPath);
      expect(config.secretsDir).toBe(fresh.secretsDir);
      expect(config.dbPath).toMatch(/single-server-v2[/\\]userdata[/\\]statev2\.sqlite$/u);
      expect(native.dbPath).toMatch(/statev2\.sqlite$/u);
      expect(touched.filter((path) => originals.has(path))).toEqual([]);
      expect(touched.filter((path) => path.includes("environment-id"))).toEqual([]);
      expect(yield* fs.exists(fresh.environmentIdPath)).toBe(false);
      for (const [path, value] of originals) expect(yield* fs.readFileString(path)).toBe(value);
    }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer))),
);
