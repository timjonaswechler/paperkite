import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ProviderInstanceId } from "@t3tools/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import { HttpClient } from "effect/http";

import * as ServerSecretStore from "../../auth/ServerSecretStore.ts";
import * as ServerConfig from "../../config.ts";
import { makeCodexChatGptAuth } from "../../provider/SingleServerCodexChatGptAuth.ts";
import { getCodexOAuthHostBinding } from "./CodexOAuthHostBinding.ts";

const bindingKey = "codex-oauth-host-binding-v1";

it.effect(
  "keeps provider binding lazy, persistent and independent of untouched legacy identity files",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped();
      const paths = yield* ServerConfig.deriveServerPaths(baseDir, undefined);
      yield* fs.makeDirectory(paths.stateDir, { recursive: true });
      const legacy = `${paths.stateDir}/environment-id`;
      yield* fs.writeFileString(legacy, "legacy-do-not-read\n");
      yield* fs.writeFileString(`${legacy}.recovery`, "legacy-recovery\n");
      let requests = 0;
      const passiveHttp = HttpClient.make(() =>
        Effect.sync(() => {
          requests++;
        }).pipe(Effect.andThen(Effect.die("Unexpected provider call"))),
      );
      const acquire = Effect.gen(function* () {
        const secrets = yield* ServerSecretStore.ServerSecretStore;
        const auth = yield* makeCodexChatGptAuth({
          instanceId: ProviderInstanceId.make("codex-test"),
        });
        expect(Option.isNone(yield* auth.read)).toBe(true);
        expect(Option.isNone(yield* secrets.get(bindingKey))).toBe(true);
        expect(requests).toBe(0);
        const first = yield* getCodexOAuthHostBinding;
        expect(first).toMatch(
          /^urn:uuid:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u,
        );
        expect(yield* getCodexOAuthHostBinding).toBe(first);
        return first;
      }).pipe(
        Effect.provide(
          ServerSecretStore.layer.pipe(
            Layer.provide(ServerConfig.layerTest(process.cwd(), baseDir)),
          ),
        ),
        Effect.provideService(HttpClient.HttpClient, passiveHttp),
      );
      const touched: string[] = [];
      const recordRead = (path: string) =>
        Effect.sync(() => {
          touched.push(path);
        });
      const watched = FileSystem.FileSystem.of({
        ...fs,
        exists: (path) => recordRead(path).pipe(Effect.andThen(fs.exists(path))),
        readFileString: (path, encoding) =>
          recordRead(path).pipe(Effect.andThen(fs.readFileString(path, encoding))),
      });
      const first = yield* acquire.pipe(Effect.provideService(FileSystem.FileSystem, watched));
      const restarted = yield* getCodexOAuthHostBinding.pipe(
        Effect.provide(
          ServerSecretStore.layer.pipe(
            Layer.provide(ServerConfig.layerTest(process.cwd(), baseDir)),
          ),
        ),
        Effect.provideService(FileSystem.FileSystem, watched),
      );
      expect(restarted).toBe(first);
      const independent = yield* Effect.gen(function* () {
        const config = yield* ServerConfig.ServerConfig;
        return { binding: yield* getCodexOAuthHostBinding, baseDir: config.baseDir };
      }).pipe(
        Effect.provide(
          ServerSecretStore.layer.pipe(
            Layer.provideMerge(
              ServerConfig.layerTest(process.cwd(), { prefix: "codex-independent-" }),
            ),
          ),
        ),
      );
      expect(independent.binding).not.toBe(first);
      expect(yield* fs.exists(independent.baseDir)).toBe(false);
      expect(touched.filter((path) => path.includes("environment-id"))).toEqual([]);
      expect(yield* fs.readFileString(legacy)).toBe("legacy-do-not-read\n");
      expect(yield* fs.readFileString(`${legacy}.recovery`)).toBe("legacy-recovery\n");
    }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);

it.effect.each(["failure", "interruption"] as const)(
  "releases the shared test directory after a host-binding read %s",
  (mode) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const acquired = yield* Deferred.make<{ baseDir: string; secretsDir: string }>();
      const reading = yield* Deferred.make<void>();
      const reads: string[] = [];
      let acquisitions = 0;
      const watched = FileSystem.FileSystem.of({
        ...fs,
        makeTempDirectoryScoped: (options) =>
          fs.makeTempDirectoryScoped(options).pipe(
            Effect.tap(() =>
              Effect.sync(() => {
                acquisitions++;
              }),
            ),
          ),
        readFile: (path) =>
          path.endsWith(`${bindingKey}.bin`)
            ? Effect.gen(function* () {
                reads.push(path);
                yield* Deferred.succeed(reading, undefined);
                return mode === "failure"
                  ? yield* PlatformError.systemError({
                      _tag: "PermissionDenied",
                      module: "FileSystem",
                      method: "readFile",
                      pathOrDescriptor: path,
                      description: "Synthetic host-binding read failure",
                    })
                  : yield* Effect.never;
              })
            : fs.readFile(path),
      });
      const fiber = yield* Effect.gen(function* () {
        const config = yield* ServerConfig.ServerConfig;
        yield* Deferred.succeed(acquired, {
          baseDir: config.baseDir,
          secretsDir: config.secretsDir,
        });
        return yield* getCodexOAuthHostBinding;
      }).pipe(
        Effect.provide(
          ServerSecretStore.layer.pipe(
            Layer.provideMerge(
              ServerConfig.layerTest(process.cwd(), { prefix: "codex-binding-lifecycle-" }),
            ),
          ),
        ),
        Effect.provideService(FileSystem.FileSystem, watched),
        Effect.forkScoped,
      );
      const config = yield* Deferred.await(acquired);
      yield* Deferred.await(reading);
      if (mode === "interruption") {
        expect(yield* fs.exists(config.baseDir)).toBe(true);
        yield* Fiber.interrupt(fiber);
      }
      const exit = yield* Fiber.await(fiber);
      if (mode === "failure") {
        expect(Option.getOrThrow(Exit.findErrorOption(exit))._tag).toBe("SecretStoreReadError");
      } else {
        expect(Exit.hasInterrupts(exit)).toBe(true);
      }
      expect(acquisitions).toBe(1);
      expect(reads).toEqual([path.join(config.secretsDir, `${bindingKey}.bin`)]);
      expect(yield* fs.exists(config.baseDir)).toBe(false);
    }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);
