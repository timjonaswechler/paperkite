import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { managedPolicyPath } from "@t3tools/shared/managedPolicyFile";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as ServerConfig from "../../config.ts";
import * as ProductStorage from "./ProductStorage.ts";
import * as Runtime from "./Runtime.ts";
import * as ManagedPolicy from "../../policy/ManagedPolicy.ts";
import * as ManagedLimits from "../../policy/managedLimits.ts";

const listener = {
  authPolicy: "unsafe-no-auth" as const,
  host: "127.0.0.1",
  tailscaleServeEnabled: false,
  privateNetworkOnly: false,
};

it.effect(
  "keeps product provider/update restrictions without pretending they are an installed authentication policy",
  () =>
    Effect.gen(function* () {
      const unmanaged = yield* ManagedPolicy.fromDocument("/fixture/no-file.json", undefined);
      for (const proof of [false, true]) {
        const effective = yield* ManagedPolicy.constrainForProduct(unmanaged, proof);
        expect(effective.summary?.productDefaultsOnly).toBe(true);
        expect(effective.document?.limits?.updates?.mode).toBe("off");
        if (proof)
          expect(effective.document?.limits?.providers?.allowedDrivers).toEqual(["acpRegistry"]);
        expect(
          yield* ManagedLimits.checkServerReachability(
            ManagedPolicy.listenerPolicy(effective),
            listener,
          ),
        ).toBe("127.0.0.1");
      }
      const administrator = yield* ManagedPolicy.fromDocument("/fixture/installed.json", {
        schemaVersion: 1,
        organization: "Example administrator",
      });
      const effective = yield* ManagedPolicy.constrainForProduct(administrator, true);
      expect(effective.summary?.productDefaultsOnly).toBeUndefined();
      const refused = yield* ManagedLimits.checkServerReachability(
        ManagedPolicy.listenerPolicy(effective),
        listener,
      ).pipe(Effect.flip);
      expect(refused._tag).toBe("ManagedPolicyRefusedError");
      expect(refused.organization).toBe("Example administrator");
    }).pipe(Effect.provideService(HostProcess.Platform, "linux")),
);

it.effect(
  "keeps installed administrator authority outside fresh product storage and refuses open startup",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const base = yield* ServerConfig.ServerConfig.pipe(
        Effect.provide(ServerConfig.layerTest(process.cwd(), { prefix: "product-policy-" })),
      );
      const paths = yield* ProductStorage.derivePaths(base.baseDir, undefined);
      const dataBaseDir = yield* ProductStorage.baseDirectory(base.baseDir);
      const authority = managedPolicyPath("linux");
      const reads: string[] = [];
      const policyFs = FileSystem.FileSystem.of({
        ...fs,
        exists: (path) => (path === authority ? Effect.succeed(true) : fs.exists(path)),
        readFileString: (path, encoding) =>
          path === authority
            ? Effect.sync(() => {
                reads.push(path);
                return JSON.stringify({
                  schemaVersion: 1,
                  organization: "Installed administrator",
                });
              })
            : fs.readFileString(path, encoding),
      });
      const policy = yield* ManagedPolicy.ManagedPolicy.pipe(
        Effect.provide(ManagedPolicy.layer),
        Effect.provideService(FileSystem.FileSystem, policyFs),
        Effect.provideService(ServerConfig.ServerConfig, {
          ...base,
          baseDir: dataBaseDir,
          ...paths,
        }),
        Effect.provideService(Runtime.Profile, Runtime.status("proof")),
        Effect.provideService(HostProcess.Platform, "linux"),
        Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({}))),
      );
      expect(paths.stateDir).not.toBe(base.stateDir);
      expect(policy.path).toBe(authority);
      expect(reads).toEqual([authority]);
      const refused = yield* ManagedLimits.checkServerReachability(
        ManagedPolicy.listenerPolicy(policy),
        listener,
      ).pipe(Effect.flip, Effect.provideService(HostProcess.Platform, "linux"));
      expect(refused._tag).toBe("ManagedPolicyRefusedError");
      expect(refused.organization).toBe("Installed administrator");
    }).pipe(Effect.provide(NodeServices.layer)),
);
