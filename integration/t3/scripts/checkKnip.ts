#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Command, Flag } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import ts from "typescript-legacy";
import { pnpmCommand } from "./pnpm.ts";

const Strings = Schema.Array(Schema.String);
const WorkspaceRule = Schema.StructWithRest(Schema.Struct({ entry: Schema.optionalKey(Strings) }), [
  Schema.Record(Schema.String, Schema.Unknown),
]);
const NativeConfig = Schema.StructWithRest(
  Schema.Struct({
    workspaces: Schema.Record(Schema.String, WorkspaceRule),
    ignoreWorkspaces: Schema.optionalKey(Strings),
    ignoreFiles: Schema.optionalKey(Strings),
    ignoreIssues: Schema.optionalKey(Schema.Record(Schema.String, Strings)),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
);
const decodeNative = Schema.decodeUnknownEffect(NativeConfig);
const encodeConfig = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const decodePackages = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Array(Schema.Struct({ path: Schema.String }))),
);
const decodeMarker = Schema.decodeEffect(
  Schema.fromJsonString(
    Schema.Struct({
      sources: Schema.Array(Schema.Struct({ source: Schema.String, target: Schema.String })),
      removals: Strings,
    }),
  ),
);
const codeFile = /\.[cm]?[jt]sx?$/;
const globLiteral = (file: string) => file.replace(/[?*[\]{}()!+@]/g, "\\$&");

class KnipCheckError extends Schema.TaggedError<
  KnipCheckError,
  { readonly brand: unique symbol }
>()("KnipCheckError", { phase: Schema.String, exitCode: Schema.Int }) {
  override get message(): string {
    return `Paperkite Knip ${this.phase} failed (exit ${this.exitCode}).`;
  }
}
class KnipSourceDriftError extends Schema.TaggedError<
  KnipSourceDriftError,
  { readonly brand: unique symbol }
>()("KnipSourceDriftError", { path: Schema.String }) {
  override get message(): string {
    return `Unowned composed source differs from the pin: ${this.path}`;
  }
}

export function productKnipConfig<C extends typeof NativeConfig.Type>(input: {
  readonly native: C;
  readonly upstreamDependencies: ReadonlyArray<string>;
  readonly targets: ReadonlyArray<string>;
  readonly availableWorkspaces: ReadonlyArray<string>;
  readonly productWorkspaces: ReadonlyArray<string>;
}) {
  const selected = new Set([...input.productWorkspaces, "paperkite"]);
  const candidates = new Set([
    ...input.availableWorkspaces,
    ...Object.keys(input.native.workspaces).filter((name) => !name.includes("*")),
  ]);
  const owned = new Set(input.targets);
  const dependencies = input.upstreamDependencies
    .filter((file) => !owned.has(file))
    .map(globLiteral);
  const workspaces = { ...input.native.workspaces };
  const server = workspaces["apps/server"];
  workspaces["apps/server"] = {
    ...server,
    entry: [
      ...(server?.entry ?? []),
      "src/paperkite/main.ts!",
      "src/paperkite/native-cli.ts!",
      "src/paperkite/prove.ts!",
    ],
  };
  if (selected.has("scripts")) {
    workspaces.scripts = {
      ...workspaces.scripts,
      entry: [...(workspaces.scripts?.entry ?? []), "sync-third-party-license-notices.ts"],
    };
  }
  workspaces.paperkite = {
    ...workspaces.paperkite,
    project: input.targets
      .filter((file) => file.startsWith("paperkite/"))
      .map((file) => file.slice("paperkite/".length)),
  };
  return {
    ...input.native,
    ignoreWorkspaces: [
      ...new Set([
        ...(input.native.ignoreWorkspaces ?? []),
        ...[...candidates].filter((name) => !selected.has(name)),
      ]),
    ],
    // Pinned, byte-equal dependency code remains in the graph; only its own dead-code diagnostics are out of scope.
    ignoreFiles: [...(input.native.ignoreFiles ?? []), ...dependencies],
    ignoreIssues: {
      ...input.native.ignoreIssues,
      ...Object.fromEntries(
        dependencies.map((file) => [
          file,
          [
            "exports",
            "nsExports",
            "types",
            "nsTypes",
            "enumMembers",
            "namespaceMembers",
            "duplicates",
          ],
        ]),
      ),
    },
    workspaces,
  };
}

const capture = Effect.fn("Paperkite.captureKnipInput")(function* (
  cwd: string,
  binary: string,
  args: ReadonlyArray<string>,
  env?: Record<string, string | undefined>,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(
    binary === "pnpm"
      ? pnpmCommand(args, { cwd, stderr: "inherit", env })
      : ChildProcess.make(binary, args, { cwd, stderr: "inherit", env, extendEnv: true }),
  );
  const [output, code] = yield* Effect.all(
    [Stream.mkString(Stream.decodeText(child.stdout)), child.exitCode],
    { concurrency: "unbounded" },
  );
  if (Number(code) !== 0)
    return yield* new KnipCheckError({ phase: "input", exitCode: Number(code) });
  return output;
}, Effect.scoped);

export const readKnipVendorIndex = Effect.fn("Paperkite.readKnipVendorIndex")(function* (
  root: string,
) {
  const localNames = yield* capture(root, "git", ["rev-parse", "--local-env-vars"]);
  // Unset repository-local hook context only in the foreign Git child, not in root index reads.
  const env = Object.fromEntries(
    localNames
      .trim()
      .split(/\r?\n/)
      .map((name) => [name, undefined]),
  );
  return yield* capture(root, "git", ["-C", "vendor/t3", "ls-files", "--stage", "-z"], env);
});

export const verifyKnipDependency = Effect.fn("Paperkite.verifyKnipDependency")(function* (
  root: string,
  workspace: string,
  file: string,
  removed: ReadonlySet<string>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const composed = path.join(workspace, file);
  if (!(yield* fs.exists(composed))) {
    if (removed.has(file)) return [];
    return yield* new KnipSourceDriftError({ path: file });
  }
  const [nativeRoot, outputRoot] = yield* Effect.all([
    fs.realPath(path.join(root, "vendor/t3")),
    fs.realPath(workspace),
  ]);
  const originalPath = path.join(nativeRoot, file);
  const actualPath = path.join(outputRoot, file);
  const [originalReal, actualReal] = yield* Effect.all([
    fs.realPath(originalPath),
    fs.realPath(actualPath),
  ]);
  if (originalReal !== originalPath || actualReal !== actualPath)
    return yield* new KnipSourceDriftError({ path: file });
  const [original, actual] = yield* Effect.all([
    fs.readFile(originalPath),
    fs.readFile(actualPath),
  ]);
  if (
    original.length === actual.length &&
    original.every((value, index) => value === actual[index])
  )
    return [file];
  // The existing TanStack-generated route tree is not pinned dependency code: keep it fully checkable.
  if (file === "apps/web/src/routeTree.gen.ts") return [];
  return yield* new KnipSourceDriftError({ path: file });
});

const checkKnip = Effect.fn("Paperkite.checkKnip")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const workspace = path.join(root, ".build/t3");
  const marker = yield* decodeMarker(
    yield* fs.readFileString(path.join(workspace, ".paperkite-composition.json")),
  );
  const parsed = ts.parseConfigFileTextToJson(
    "knip.jsonc",
    yield* fs.readFileString(path.join(workspace, "knip.jsonc")),
  );
  if (parsed.error) return yield* new KnipCheckError({ phase: "configuration parse", exitCode: 1 });
  const native = yield* decodeNative(parsed.config);
  const all = yield* decodePackages(
    yield* capture(workspace, "pnpm", ["-r", "list", "--depth", "-1", "--json"]),
  );
  const selected = yield* decodePackages(
    yield* capture(workspace, "pnpm", [
      "--filter",
      "t3...",
      "--filter",
      "@t3tools/web...",
      "--filter",
      "@t3tools/scripts...",
      "list",
      "--depth",
      "-1",
      "--json",
    ]),
  );
  const relativeWorkspace = (directory: string) =>
    path.relative(workspace, directory).split(path.sep).join("/") || ".";
  const availableWorkspaces = all.map((item) => relativeWorkspace(item.path));
  const productWorkspaces = selected.map((item) => relativeWorkspace(item.path));
  if (!["apps/server", "apps/web", "scripts"].every((name) => productWorkspaces.includes(name)))
    return yield* new KnipCheckError({ phase: "missing product roots", exitCode: 1 });
  if (
    [...availableWorkspaces, ...productWorkspaces].some(
      (name) => name.startsWith("..") || path.isAbsolute(name),
    )
  )
    return yield* new KnipCheckError({ phase: "workspace boundary", exitCode: 1 });
  const owningWorkspace = (file: string) =>
    [...availableWorkspaces, "paperkite"]
      .filter((name) => name !== "." && file.startsWith(name + "/"))
      .sort((a, b) => b.length - a.length)[0] ?? ".";
  const targets = marker.sources.map((entry) => entry.target);
  if (
    targets.some(
      (file) =>
        codeFile.test(file) && ![...productWorkspaces, "paperkite"].includes(owningWorkspace(file)),
    )
  )
    return yield* new KnipCheckError({ phase: "owned source outside product scope", exitCode: 1 });
  const owned = new Set(targets);
  const removed = new Set(marker.removals);
  const files = (yield* readKnipVendorIndex(root))
    .split("\0")
    .filter(Boolean)
    .flatMap((entry) => {
      const split = entry.indexOf("\t");
      const file = entry.slice(split + 1);
      return entry.startsWith("100") &&
        codeFile.test(file) &&
        !owned.has(file) &&
        productWorkspaces.includes(owningWorkspace(file))
        ? [file]
        : [];
    });
  const dependencies = yield* Effect.forEach(
    files,
    (file) => verifyKnipDependency(root, workspace, file, removed),
    { concurrency: 8 },
  );
  const config = productKnipConfig({
    native,
    upstreamDependencies: dependencies.flat(),
    targets,
    availableWorkspaces,
    productWorkspaces,
  });
  const scratch = yield* fs.makeTempDirectoryScoped({
    directory: workspace,
    prefix: ".paperkite-knip-",
  });
  const configuration = path.join(scratch, "knip.json");
  yield* fs.writeFileString(configuration, yield* encodeConfig(config));
  yield* Console.log(
    `Paperkite Knip: ${productWorkspaces.length} product/dependency workspaces plus owned bootstrap; all owned sources remain checked.`,
  );
  const failures: string[] = [];
  for (const [phase, args] of [
    ["files/dependencies", ["--include", "files,dependencies"]],
    ["exports", ["--exports", "--preprocessor", "./scripts/knip-schemas.ts"]],
  ] as const) {
    const child = yield* spawner.spawn(
      pnpmCommand(["exec", "knip", "--config", configuration, "--no-config-hints", ...args], {
        cwd: workspace,
        stdin: "inherit",
        stdout: "inherit",
        stderr: "inherit",
      }),
    );
    const code = Number(yield* child.exitCode);
    if (code !== 0) failures.push(phase);
  }
  if (failures.length > 0)
    return yield* new KnipCheckError({ phase: failures.join(" and "), exitCode: 1 });
}, Effect.scoped);

const command = Command.make("check-knip", { root: Flag.String("root") }, ({ root }) =>
  checkKnip(root),
);
if (import.meta.main)
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
