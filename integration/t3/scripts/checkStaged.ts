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

const Sources = Schema.Struct({
  sources: Schema.Array(Schema.Struct({ source: Schema.String, target: Schema.String })),
});
const decodeSources = Schema.decodeEffect(Schema.fromJsonString(Sources));

class StagedCheckFailedError extends Schema.TaggedError<
  StagedCheckFailedError,
  { readonly brand: unique symbol }
>()("StagedCheckFailedError", { check: Schema.String, exitCode: Schema.Int }) {
  override get message(): string {
    return `Pre-commit ${this.check} failed (exit ${this.exitCode}).`;
  }
}

export function stagedCheckPlan(
  changes: ReadonlyArray<{ readonly path: string; readonly deleted: boolean }>,
  sources: ReadonlyArray<{ readonly source: string; readonly target: string }>,
) {
  const changed = new Set(changes.map((entry) => entry.path));
  const compositionChanged = [
    "integration/t3/composition.json",
    "integration/t3/upstream.json",
    "integration/t3/product-lock.yaml",
    "vendor/t3",
  ].some((file) => changed.has(file));
  const targets = new Set(compositionChanged ? sources.map((entry) => entry.target) : []);
  const originals = new Set<string>();
  for (const entry of changes) {
    if (entry.deleted || entry.path === "vendor/t3") continue;
    const matches = sources.filter((source) => source.source === entry.path);
    if (matches.length === 0) originals.add(entry.path);
    else for (const match of matches) targets.add(match.target);
  }
  return {
    targets: [...targets].sort(),
    originals: [...originals].sort(),
    knip:
      compositionChanged ||
      changes.some((entry) =>
        /\.(?:[cm]?[jt]sx?)$|(?:^|\/)(?:package\.json|knip\.jsonc)$/.test(entry.path),
      ),
  };
}

const runCheck = Effect.fn("Paperkite.runStagedCheck")(function* (
  workspace: string,
  check: string,
  args: ReadonlyArray<string>,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  yield* Console.log(`Pre-commit: ${check}`);
  const child = yield* spawner.spawn(
    ChildProcess.make("pnpm", ["--config.verify-deps-before-run=error", ...args], {
      cwd: workspace,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    }),
  );
  const exitCode = Number(yield* child.exitCode);
  if (exitCode !== 0) return yield* new StagedCheckFailedError({ check, exitCode });
}, Effect.scoped);

const checkStaged = Effect.fn("Paperkite.checkStaged")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const workspace = path.join(root, ".build/t3");
  const marker = yield* fs.readFileString(path.join(workspace, ".paperkite-composition.json"));
  const { sources } = yield* decodeSources(marker);
  const diff = yield* Effect.gen(function* () {
    const child = yield* spawner.spawn(
      ChildProcess.make("git", ["diff", "--cached", "--name-status", "--no-renames", "-z"], {
        cwd: root,
        stderr: "inherit",
      }),
    );
    const [output, code] = yield* Effect.all(
      [Stream.mkString(Stream.decodeText(child.stdout)), child.exitCode],
      { concurrency: "unbounded" },
    );
    if (Number(code) !== 0)
      return yield* new StagedCheckFailedError({ check: "index read", exitCode: Number(code) });
    return output.split("\0").filter(Boolean);
  }).pipe(Effect.scoped);
  const changes = [];
  for (let index = 0; index < diff.length; index += 2) {
    const status = diff[index];
    const file = diff[index + 1];
    if (status === undefined || file === undefined)
      return yield* new StagedCheckFailedError({ check: "index format", exitCode: 1 });
    changes.push({ path: file, deleted: status === "D" });
  }
  const plan = stagedCheckPlan(changes, sources);
  const files = [
    ...plan.targets.map((file) => path.join(workspace, file)),
    ...plan.originals.map((file) => path.join(root, file)),
  ];
  // Absolute paths preserve the Native config context without '..'; batches fit macOS argv limits.
  for (let index = 0; index < files.length; index += 128) {
    yield* runCheck(workspace, "format", [
      "exec",
      "vp",
      "fmt",
      "--check",
      "--no-error-on-unmatched-pattern",
      ...files.slice(index, index + 128),
    ]);
  }
  for (let index = 0; index < files.length; index += 128) {
    yield* runCheck(workspace, "lint", [
      "exec",
      "vp",
      "lint",
      "--report-unused-disable-directives-severity",
      "error",
      "--deny-warnings",
      "--no-error-on-unmatched-pattern",
      ...files.slice(index, index + 128),
    ]);
  }
  if (plan.knip)
    yield* runCheck(workspace, "knip", [
      "--filter",
      "@t3tools/scripts",
      "run",
      "paperkite:check-knip",
      "--root",
      root,
    ]);
  yield* Console.log("Pre-commit checks passed; no source files or index entries were rewritten.");
});

const command = Command.make("check-staged", { root: Flag.String("root") }, ({ root }) =>
  checkStaged(root),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
