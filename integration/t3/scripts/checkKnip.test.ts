import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { productKnipConfig, readKnipVendorIndex, verifyKnipDependency } from "./checkKnip.ts";

const Items = Schema.optionalKey(Schema.Array(Schema.Struct({ name: Schema.String })));
const decodeReport = Schema.decodeEffect(
  Schema.fromJsonString(
    Schema.Struct({
      issues: Schema.Array(
        Schema.Struct({ file: Schema.String, dependencies: Items, exports: Items, files: Items }),
      ),
    }),
  ),
);

it("preserves native checks while deriving dependency ownership and product entrypoints", () => {
  const entry = Object.freeze(["src/bin.ts!"]);
  const native = {
    rules: { types: "off" },
    workspaces: {
      "apps/server": { entry },
      "apps/mobile/modules/example": { entry: ["index.ts"] },
      "packages/*": { includeEntryExports: true },
    },
  };
  const config = productKnipConfig({
    native,
    upstreamDependencies: ["apps/server/src/native.ts", "apps/server/src/own.ts"],
    targets: ["apps/server/src/own.ts", "paperkite/tooling/bootstrap.mjs"],
    availableWorkspaces: [".", "apps/server", "apps/mobile"],
    productWorkspaces: ["apps/server"],
  });
  expect(config.rules).toEqual({ types: "off" });
  expect(config.ignoreWorkspaces).toEqual([".", "apps/mobile", "apps/mobile/modules/example"]);
  expect(config.ignoreFiles).toEqual(["apps/server/src/native.ts"]);
  expect(config.ignoreIssues["apps/server/src/own.ts"]).toBeUndefined();
  expect(config.workspaces["apps/server"]?.entry).toEqual([
    "src/bin.ts!",
    "src/paperkite/main.ts!",
    "src/paperkite/native-cli.ts!",
    "src/paperkite/prove.ts!",
  ]);
  expect(config.workspaces["packages/*"]).toEqual({ includeEntryExports: true });
  expect(config.workspaces.paperkite?.project).toEqual(["tooling/bootstrap.mjs"]);
  expect(entry).toEqual(["src/bin.ts!"]);
  expect(config.workspaces.scripts).toBeUndefined();
  const scriptEntries = Object.freeze(["knip-schemas.ts"]);
  const withScripts = productKnipConfig({
    native: { ...native, workspaces: { ...native.workspaces, scripts: { entry: scriptEntries } } },
    upstreamDependencies: [],
    targets: [],
    availableWorkspaces: ["scripts"],
    productWorkspaces: ["scripts"],
  });
  expect(withScripts.workspaces.scripts?.entry).toEqual([
    "knip-schemas.ts",
    "sync-third-party-license-notices.ts",
  ]);
  expect(scriptEntries).toEqual(["knip-schemas.ts"]);
});

it.effect("never exempts changed, redirected or undeclared missing native source", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "paperkite-knip-ownership-" });
    const workspace = path.join(root, "composed");
    const file = "apps/server/src/native.ts";
    for (const base of [path.join(root, "vendor/t3"), workspace]) {
      yield* fs.makeDirectory(path.join(base, "apps/server/src"), { recursive: true });
      yield* fs.writeFileString(path.join(base, file), "export const value = 7;\n");
    }
    expect(yield* verifyKnipDependency(root, workspace, file, new Set())).toEqual([file]);
    yield* fs.writeFileString(path.join(workspace, file), "export const changed = 9;\n");
    expect(
      (yield* verifyKnipDependency(root, workspace, file, new Set()).pipe(Effect.flip))._tag,
    ).toBe("KnipSourceDriftError");
    yield* fs.remove(path.join(workspace, file));
    expect(
      (yield* verifyKnipDependency(root, workspace, file, new Set()).pipe(Effect.flip))._tag,
    ).toBe("KnipSourceDriftError");
    expect(yield* verifyKnipDependency(root, workspace, file, new Set([file]))).toEqual([]);
    const outside = path.join(root, "outside.ts");
    yield* fs.writeFileString(outside, "export const value = 7;\n");
    yield* fs.symlink(outside, path.join(workspace, file));
    expect(
      (yield* verifyKnipDependency(root, workspace, file, new Set()).pipe(Effect.flip))._tag,
    ).toBe("KnipSourceDriftError");
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live(
  "reads the vendor index in a real Git hook without replacing the root alternate index",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const fixture = yield* fs.makeTempDirectoryScoped({ prefix: "paperkite-knip-hook-" });
      const root = path.join(fixture, "project");
      const vendor = path.join(root, "vendor/t3");
      const workspace = path.join(root, ".build/t3");
      const file = "apps/server/src/native.ts";
      const bytes = "export const native = 17;\n";
      const write = Effect.fn("KnipHookTest.write")(function* (
        base: string,
        name: string,
        value: string,
      ) {
        yield* fs.makeDirectory(path.dirname(path.join(base, name)), { recursive: true });
        yield* fs.writeFileString(path.join(base, name), value);
      });
      const git = Effect.fn("KnipHookTest.git")(function* (
        cwd: string,
        args: ReadonlyArray<string>,
        env?: Record<string, string>,
      ) {
        const child = yield* spawner.spawn(
          ChildProcess.make("git", args, { cwd, env, extendEnv: true }),
        );
        const [output, error, code] = yield* Effect.all(
          [
            Stream.mkString(Stream.decodeText(child.stdout)),
            Stream.mkString(Stream.decodeText(child.stderr)),
            child.exitCode,
          ],
          { concurrency: "unbounded" },
        );
        return { output, error, code: Number(code) };
      }, Effect.scoped);
      const checkedGit = Effect.fn("KnipHookTest.checkedGit")(function* (
        cwd: string,
        args: ReadonlyArray<string>,
        env?: Record<string, string>,
      ) {
        const result = yield* git(cwd, args, env);
        expect(result.code, result.error).toBe(0);
        return result.output;
      });
      yield* fs.makeDirectory(vendor, { recursive: true });
      yield* checkedGit(root, ["init", "--quiet"]);
      yield* checkedGit(vendor, [
        "init",
        "--quiet",
        "--separate-git-dir",
        path.join(fixture, "vendor-git"),
      ]);
      yield* write(vendor, file, bytes);
      yield* checkedGit(vendor, ["add", file]);
      const identity = [
        "-c",
        "user.name=Synthetic Knip Fixture",
        "-c",
        "user.email=knip-fixture@example.invalid",
      ];
      yield* checkedGit(vendor, [...identity, "commit", "--quiet", "-m", "synthetic vendor"]);
      expect((yield* fs.stat(path.join(vendor, ".git"))).type).toBe("File");
      const blob = (yield* checkedGit(vendor, ["rev-parse", `HEAD:${file}`])).trim();
      expect(yield* checkedGit(vendor, ["show", `HEAD:${file}`])).toBe(bytes);
      const expected = `100644 ${blob} 0\t${file}\0`;
      expect(yield* readKnipVendorIndex(root)).toBe(expected);
      const pin = (yield* checkedGit(vendor, ["rev-parse", "HEAD"])).trim();
      yield* checkedGit(root, ["update-index", "--add", "--cacheinfo", `160000,${pin},vendor/t3`]);
      yield* write(root, "root-only.ts", "export const root = 29;\n");
      yield* checkedGit(root, ["add", "root-only.ts"]);
      yield* write(workspace, file, bytes);
      const runner = path.join(fixture, "hook.mjs");
      yield* fs.writeFileString(
        runner,
        `
import * as NodeServices from ${JSON.stringify(import.meta.resolve("@effect/platform-node/NodeServices"))};
import * as NodeRuntime from ${JSON.stringify(import.meta.resolve("@effect/platform-node/NodeRuntime"))};
import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
import * as Config from ${JSON.stringify(import.meta.resolve("effect/Config"))};
import * as FileSystem from ${JSON.stringify(import.meta.resolve("effect/FileSystem"))};
import { ChildProcess, ChildProcessSpawner } from ${JSON.stringify(import.meta.resolve("effect/process"))};
import { readKnipVendorIndex, verifyKnipDependency } from ${JSON.stringify(new URL("./checkKnip.ts", import.meta.url).href)};
Effect.gen(function* () {
  const root = ${JSON.stringify(root)};
  const index = yield* readKnipVendorIndex(root);
  const unchanged = yield* verifyKnipDependency(root, ${JSON.stringify(workspace)}, ${JSON.stringify(file)}, new Set());
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const rootIndex = yield* spawner.string(ChildProcess.make("git", ["ls-files", "--stage", "-z"], { cwd: root }));
  const ambientIndex = yield* Config.String("GIT_INDEX_FILE");
  const fs = yield* FileSystem.FileSystem;
  yield* fs.writeFileString(${JSON.stringify(path.join(fixture, "hook-result.json"))}, JSON.stringify({ index, rootIndex, ambientIndex, unchanged }));
}).pipe(Effect.scoped, Effect.provide(NodeServices.layer), NodeRuntime.runMain);
`,
      );
      // The hook is synthetic test data; the real project hook/config is never changed.
      yield* write(
        root,
        ".git/hooks/pre-commit",
        `#!/bin/sh\nexec node '${runner.replaceAll("'", "'\\''")}'\n`,
      );
      yield* fs.chmod(path.join(root, ".git/hooks/pre-commit"), 0o755);
      const decodeHook = Schema.decodeEffect(
        Schema.fromJsonString(
          Schema.Struct({
            index: Schema.String,
            rootIndex: Schema.String,
            ambientIndex: Schema.String,
            unchanged: Schema.Array(Schema.String),
          }),
        ),
      );
      yield* checkedGit(root, [...identity, "commit", "--quiet", "-m", "synthetic root hook"]);
      const normalReport = yield* decodeHook(
        yield* fs.readFileString(path.join(fixture, "hook-result.json")),
      );
      expect(normalReport.index).toBe(expected);
      expect(normalReport.ambientIndex).toBe(".git/index");
      expect(normalReport.unchanged).toEqual([file]);
      const defaultIndex = yield* checkedGit(root, ["ls-files", "--stage", "-z"]);
      expect(normalReport.rootIndex).toBe(defaultIndex);
      const alternate = path.join(root, ".git/alternate-index");
      yield* fs.copyFile(path.join(root, ".git/index"), alternate);
      const context = {
        GIT_INDEX_FILE: alternate,
        GIT_DIR: path.join(root, ".git"),
        GIT_WORK_TREE: root,
      };
      yield* write(root, "alternate-only.ts", "export const alternate = 41;\n");
      yield* checkedGit(root, ["add", "alternate-only.ts"], context);
      const alternateIndex = yield* checkedGit(root, ["ls-files", "--stage", "-z"], context);
      expect(alternateIndex).not.toBe(defaultIndex);
      expect(alternateIndex).toContain("\talternate-only.ts\0");
      yield* checkedGit(root, ["hook", "run", "pre-commit"], context);
      const report = yield* decodeHook(
        yield* fs.readFileString(path.join(fixture, "hook-result.json")),
      );
      expect(report.index).toBe(expected);
      expect(report.rootIndex).toBe(alternateIndex);
      expect(report.ambientIndex).toBe(alternate);
      expect(yield* checkedGit(root, ["ls-files", "--stage", "-z"])).toBe(defaultIndex);
      yield* write(workspace, file, "export const changed = 53;\n");
      const drift = yield* git(root, ["hook", "run", "pre-commit"], context);
      expect(drift.code).toBe(1);
      expect(drift.error).toContain("Unowned composed source differs from the pin");
      yield* write(workspace, file, bytes);
      yield* write(vendor, file, "export const dirty = 67;\n");
      const dirty = yield* git(root, ["hook", "run", "pre-commit"], context);
      expect(dirty.code).toBe(1);
      expect(dirty.error).toContain("Unowned composed source differs from the pin");
      yield* write(vendor, file, bytes);
      yield* fs.writeFileString(
        path.join(vendor, ".git"),
        `gitdir: ${path.join(fixture, "missing-git-directory")}\n`,
      );
      const broken = yield* git(root, ["hook", "run", "pre-commit"], context);
      expect(broken.code).toBe(1);
      expect(broken.error).toContain("Paperkite Knip input failed (exit 128)");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "the real Knip engine follows native imports and still rejects owned dead code and unused dependencies",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "paperkite-knip-engine-" });
      const write = Effect.fn("KnipTest.write")(function* (file: string, value: string) {
        yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true });
        yield* fs.writeFileString(path.join(root, file), value);
      });
      yield* write(
        "package.json",
        JSON.stringify({ private: true, workspaces: ["apps/*", "paperkite"] }),
      );
      yield* write("paperkite/package.json", JSON.stringify({ name: "bootstrap", private: true }));
      yield* write(
        "apps/server/package.json",
        JSON.stringify({
          name: "t3",
          private: true,
          type: "module",
          dependencies: { "fixture-used": "1.0.0", "fixture-unused": "1.0.0" },
        }),
      );
      yield* write(
        "apps/mobile/package.json",
        JSON.stringify({
          name: "out-of-product",
          private: true,
          devDependencies: { "vite-plus": "1.4.0" },
        }),
      );
      yield* write(
        "apps/mobile/tsconfig.json",
        JSON.stringify({ extends: "expo/tsconfig.base.json" }),
      );
      yield* write("apps/mobile/src/index.ts", "export const unsupported = 1;\n");
      yield* write(
        "apps/mobile/vite.config.ts",
        'throw new Error("An excluded product surface must not load");',
      );
      for (const name of ["fixture-used", "fixture-unused"]) {
        yield* write(
          `node_modules/${name}/package.json`,
          JSON.stringify({ name, version: "1.0.0", type: "module", exports: "./index.js" }),
        );
        yield* write(`node_modules/${name}/index.js`, "export const external = 7;\n");
      }
      yield* write(
        "apps/server/src/native.ts",
        'import { external } from "fixture-used"; export const native = external; export const nativeApi = 2;\n',
      );
      yield* write("apps/server/src/own.ts", "export const used = 3; export const ownDead = 4;\n");
      yield* write("apps/server/src/orphan.ts", "export const orphan = 5;\n");
      yield* write(
        "apps/server/src/paperkite/main.ts",
        'import { native } from "../native.ts"; import { used } from "../own.ts"; console.log(native + used);\n',
      );
      yield* write("apps/server/src/paperkite/native-cli.ts", 'import "./main.ts";\n');
      yield* write("apps/server/src/paperkite/prove.ts", 'import "./main.ts";\n');
      const config = productKnipConfig({
        native: { workspaces: { "apps/server": { includeEntryExports: true } } },
        upstreamDependencies: ["apps/server/src/native.ts", "apps/server/src/own.ts"],
        targets: ["apps/server/src/own.ts", "apps/server/src/orphan.ts"],
        availableWorkspaces: [".", "apps/server", "apps/mobile"],
        productWorkspaces: ["apps/server"],
      });
      yield* write("knip.json", JSON.stringify(config));
      const cwd = yield* path.fromFileUrl(new URL("../../", import.meta.url));
      const child = yield* spawner.spawn(
        ChildProcess.make(
          "pnpm",
          [
            "--config.verify-deps-before-run=error",
            "exec",
            "knip",
            "--directory",
            root,
            "--config",
            path.join(root, "knip.json"),
            "--include",
            "files,dependencies,exports",
            "--reporter",
            "json",
            "--no-config-hints",
          ],
          { cwd },
        ),
      );
      const [output, code, error] = yield* Effect.all(
        [
          Stream.mkString(Stream.decodeText(child.stdout)),
          child.exitCode,
          Stream.mkString(Stream.decodeText(child.stderr)),
        ],
        { concurrency: "unbounded" },
      );
      expect(Number(code), error).toBe(1);
      const report = yield* decodeReport(output);
      expect(
        report.issues.flatMap((issue) => (issue.files ?? []).map((item) => item.name)),
      ).toEqual(["apps/server/src/orphan.ts"]);
      expect(
        report.issues.flatMap((issue) => (issue.exports ?? []).map((item) => item.name)),
      ).toEqual(["ownDead"]);
      expect(
        report.issues.flatMap((issue) => (issue.dependencies ?? []).map((item) => item.name)),
      ).toEqual(["fixture-unused"]);
      expect(error).not.toContain("An excluded product surface");
      expect(error).not.toContain("expo/tsconfig.base.json");
      yield* write(
        "knip-unscoped.json",
        JSON.stringify({
          ...config,
          ignoreWorkspaces: config.ignoreWorkspaces.filter((name) => name !== "apps/mobile"),
        }),
      );
      const unscoped = yield* spawner.spawn(
        ChildProcess.make(
          "pnpm",
          [
            "--config.verify-deps-before-run=error",
            "exec",
            "knip",
            "--directory",
            root,
            "--config",
            path.join(root, "knip-unscoped.json"),
            "--files",
            "--reporter",
            "json",
            "--no-config-hints",
          ],
          { cwd },
        ),
      );
      const [diagnostics, unscopedCode] = yield* Effect.all(
        [
          Stream.mkString(Stream.decodeText(unscoped.stderr)),
          unscoped.exitCode,
          Stream.runDrain(unscoped.stdout),
        ],
        { concurrency: "unbounded" },
      );
      expect(Number(unscopedCode)).toBe(1);
      expect(diagnostics).toContain("expo/tsconfig.base.json");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
