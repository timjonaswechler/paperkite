import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { ChildProcessSpawner } from "effect/process";
import { pnpmCommand } from "./pnpm.ts";

it.live.each(["false", "warn", undefined])(
  "revalidates native pnpm dependencies with an inherited %s policy",
  (policy) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      for (const missingDependency of [true, false]) {
        const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "paperkite-pnpm-effect-" });
        yield* fs.makeDirectory(path.join(cwd, "node_modules"));
        yield* fs.writeFileString(
          path.join(cwd, "package.json"),
          JSON.stringify({
            name: "own-pnpm-effect-fixture",
            private: true,
            ...(missingDependency
              ? { dependencies: { "never-installed-synthetic-package": "1.0.0" } }
              : {}),
          }),
        );
        yield* fs.writeFileString(
          path.join(cwd, ".npmrc"),
          "verify-deps-before-run=error\noffline=true\n",
        );
        yield* fs.writeFileString(
          path.join(cwd, "marker.cjs"),
          'console.log("OWN_NATIVE_OPERATION_REACHED", process.env.OWN_FORWARDED_VALUE);\n',
        );
        const env = {
          pnpm_config_verify_deps_before_run: policy,
          OWN_FORWARDED_VALUE: "fixture-value",
        };
        const config = yield* spawner.string(
          pnpmCommand(["config", "get", "verify-deps-before-run"], { cwd, env }),
        );
        expect(config.trim()).toBe("error");
        const child = yield* spawner.spawn(
          pnpmCommand(["exec", "node", "marker.cjs"], { cwd, env }),
        );
        const [code, stdout, stderr] = yield* Effect.all(
          [
            child.exitCode,
            Stream.mkString(Stream.decodeText(child.stdout)),
            Stream.mkString(Stream.decodeText(child.stderr)),
          ],
          { concurrency: "unbounded" },
        );
        expect(Number(code), stderr).toBe(missingDependency ? 1 : 0);
        expect(stdout.includes("OWN_NATIVE_OPERATION_REACHED")).toBe(!missingDependency);
        if (missingDependency) expect(stderr).toContain("ERR_PNPM_VERIFY_DEPS_BEFORE_RUN");
        else expect(stdout).toContain("OWN_NATIVE_OPERATION_REACHED fixture-value");
      }
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
