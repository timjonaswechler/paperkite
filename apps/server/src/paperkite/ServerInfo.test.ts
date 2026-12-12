import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as ServerInfo from "./ServerInfo.ts";
import * as Runtime from "./integration/Runtime.ts";

it.effect(
  "describes the product without an identity service or any legacy identity-file access",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped();
      const config = yield* ServerConfig.deriveServerPaths(baseDir, undefined);
      yield* fs.makeDirectory(config.stateDir, { recursive: true });
      const legacy = `${config.stateDir}/environment-id`;
      yield* fs.writeFileString(legacy, "old-identity\n");
      yield* fs.writeFileString(`${legacy}.recovery`, "old-recovery\n");
      const reads: string[] = [];
      const record = (path: string) =>
        Effect.sync(() => {
          reads.push(path);
        });
      const guardedFs = FileSystem.FileSystem.of({
        ...fs,
        exists: (path) => record(path).pipe(Effect.andThen(fs.exists(path))),
        readFileString: (path, encoding) =>
          record(path).pipe(Effect.andThen(fs.readFileString(path, encoding))),
      });
      const descriptor = yield* Effect.gen(function* () {
        const server = yield* ServerInfo.ServerInfo;
        return yield* server.getDescriptor;
      }).pipe(
        Effect.provide(
          ServerInfo.layer.pipe(
            Layer.provide(ServerConfig.layerTest(process.cwd(), baseDir)),
            Layer.provide(
              ConfigProvider.layer(
                ConfigProvider.fromEnv({
                  env: {
                    T3CODE_ENVIRONMENT_LABEL: "Paperkite test",
                    T3CODE_ENVIRONMENT_MACHINE_KIND: "laptop",
                  },
                }),
              ),
            ),
          ),
        ),
        Effect.provideService(Runtime.Profile, Runtime.status("proof")),
        Effect.provideService(FileSystem.FileSystem, guardedFs),
        Effect.provideService(HostProcess.Environment, {}),
        Effect.provideService(HostProcess.Arguments, ["node", "/isolated/paperkite-server.mjs"]),
      );
      expect(descriptor.label).toBe("Paperkite test");
      expect(descriptor).not.toHaveProperty("environmentId");
      expect(descriptor.capabilities).toMatchObject({
        agentFeedback: false,
        sideChats: true,
        peerLinks: false,
        additionalEnvironments: false,
        accessTokenRenewal: false,
        pairing: false,
      });
      expect(reads.filter((path) => path.includes("environment-id"))).toEqual([]);
      expect(yield* fs.readFileString(legacy)).toBe("old-identity\n");
      expect(yield* fs.readFileString(`${legacy}.recovery`)).toBe("old-recovery\n");
    }).pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))),
);
