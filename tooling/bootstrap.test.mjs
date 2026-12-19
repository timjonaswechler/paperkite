import * as NodeAssert from "node:assert/strict";
import * as NodeFS from "node:fs";
import * as NodeCrypto from "node:crypto";
import * as NodeChildProcess from "node:child_process";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";

import "./ci-checkout.test.mjs";

import {
  applyOverlay,
  assertIndexMatchesWorkingTree,
  installHooks,
  isolatedEnvironment,
  planOverlay,
  planUpstreamUpdate,
  safePath,
} from "./bootstrap.mjs";

NodeTest.test(
  "runtime launch drops inherited T3 connection and Vite configuration without redirecting HOME",
  () => {
    NodeAssert.deepEqual(
      isolatedEnvironment({
        T3CODE_HOME: "/existing/data",
        T3_BOOT_SERVICE_UNIT: "existing.service",
        T3_API_TOKEN: "ambient-test-token",
        VITE_DEV_SERVER_URL: "http://existing.invalid",
        HOME: "/user",
        PATH: "/bin",
        PAPERKITE_ROOT: "/checkout",
      }),
      { HOME: "/user", PATH: "/bin", PAPERKITE_ROOT: "/checkout" },
    );
  },
);

function fixture(t) {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "paperkite-composition-"));
  t.after(() => NodeFS.rmSync(root, { recursive: true, force: true }));
  const project = NodePath.join(root, "project");
  const upstream = NodePath.join(root, "upstream");
  const output = NodePath.join(root, "output");
  for (const dir of [project, upstream, output]) NodeFS.mkdirSync(dir);
  const write = (base, file, text) => {
    const target = NodePath.join(base, file);
    NodeFS.mkdirSync(NodePath.dirname(target), { recursive: true });
    NodeFS.writeFileSync(target, text);
  };
  return { root, project, upstream, output, write };
}

const empty = () => ({ additions: [], overrides: [] });

NodeTest.test(
  "pre-commit rejects partial staging and untracked inputs without changing either",
  (t) => {
    const f = fixture(t);
    const gitAt = (...args) =>
      NodeChildProcess.execFileSync("git", ["-C", f.project, ...args], { encoding: "utf8" });
    gitAt("init", "--quiet");
    f.write(f.project, "entry.ts", "staged source\n");
    gitAt("add", "entry.ts");
    const index = assertIndexMatchesWorkingTree(f.project);
    f.write(f.project, "entry.ts", "unstaged source that could mask a bad staged version\n");
    NodeAssert.throws(() => assertIndexMatchesWorkingTree(f.project), /match the index/);
    NodeAssert.equal(gitAt("ls-files", "--stage", "-z"), index);
    NodeAssert.equal(
      NodeFS.readFileSync(NodePath.join(f.project, "entry.ts"), "utf8"),
      "unstaged source that could mask a bad staged version\n",
    );
    gitAt("add", "entry.ts");
    f.write(f.project, "not-yet-staged.ts", "untracked source\n");
    NodeAssert.throws(() => assertIndexMatchesWorkingTree(f.project), /match the index/);
    gitAt("add", "not-yet-staged.ts");
    NodeAssert.equal(assertIndexMatchesWorkingTree(f.project), gitAt("ls-files", "--stage", "-z"));
  },
);

NodeTest.test(
  "owned hooks use the configured runtime and preserve custom hook configuration",
  (t) => {
    const f = fixture(t);
    const gitAt = (...args) =>
      NodeChildProcess.execFileSync("git", ["-C", f.project, ...args], { encoding: "utf8" }).trim();
    gitAt("init", "--quiet");
    const hook = NodePath.join(f.project, "tooling/hooks/pre-commit");
    NodeFS.mkdirSync(NodePath.dirname(hook), { recursive: true });
    NodeFS.copyFileSync(new URL("./hooks/pre-commit", import.meta.url), hook);
    NodeFS.chmodSync(hook, 0o755);
    f.write(
      f.project,
      "tooling/bootstrap.mjs",
      'process.stdout.write(process.argv[2] + "\\n"); process.exitCode = 7;\n',
    );
    installHooks(f.project, process.execPath, "/synthetic/pnpm/bin/pnpm");
    NodeAssert.equal(gitAt("config", "--local", "--get", "core.hooksPath"), "tooling/hooks");
    const result = NodeChildProcess.spawnSync(hook, { cwd: f.project, encoding: "utf8" });
    NodeAssert.equal(result.status, 7);
    NodeAssert.equal(result.stdout, "pre-commit\n");
    gitAt("config", "--local", "core.hooksPath", "custom-hooks");
    NodeAssert.throws(
      () => installHooks(f.project, process.execPath, "/different/pnpm"),
      /custom hooks/,
    );
    NodeAssert.equal(gitAt("config", "--local", "--get", "core.hooksPath"), "custom-hooks");
    NodeAssert.equal(
      gitAt("config", "--local", "--get", "paperkite.pnpm"),
      "/synthetic/pnpm/bin/pnpm",
    );
    gitAt("config", "--local", "core.hooksPath", ".build/t3/.vite-hooks/_");
    NodeFS.chmodSync(hook, 0o644);
    NodeAssert.throws(() => installHooks(f.project, process.execPath, "/different/pnpm"));
    NodeAssert.equal(
      gitAt("config", "--local", "--get", "core.hooksPath"),
      ".build/t3/.vite-hooks/_",
    );
  },
);

NodeTest.test(
  "setup restores the owned hook after native prepare, including failed installs",
  (t) => {
    const f = fixture(t);
    const gitAt = (cwd, ...args) =>
      NodeChildProcess.execFileSync("git", ["-C", cwd, ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
    const manifest = { engines: { node: process.versions.node }, packageManager: "pnpm@12.14.0" };
    gitAt(f.upstream, "init", "--quiet");
    f.write(f.upstream, "package.json", JSON.stringify(manifest));
    gitAt(f.upstream, "add", ".");
    gitAt(
      f.upstream,
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "fixture",
    );
    const pin = gitAt(f.upstream, "rev-parse", "HEAD");
    NodeFS.mkdirSync(NodePath.join(f.project, "vendor"));
    NodeChildProcess.execFileSync("git", [
      "clone",
      "--quiet",
      "--no-hardlinks",
      f.upstream,
      NodePath.join(f.project, "vendor/t3"),
    ]);
    gitAt(f.project, "init", "--quiet");
    gitAt(f.project, "update-index", "--add", "--cacheinfo", `160000,${pin},vendor/t3`);
    f.write(f.project, "package.json", JSON.stringify(manifest));
    f.write(
      f.project,
      "integration/t3/upstream.json",
      JSON.stringify({ commit: pin, repository: f.upstream }),
    );
    f.write(f.project, "integration/t3/composition.json", JSON.stringify(empty()));
    NodeFS.mkdirSync(NodePath.join(f.project, "tooling"));
    NodeFS.copyFileSync(
      new URL("./bootstrap.mjs", import.meta.url),
      NodePath.join(f.project, "tooling/bootstrap.mjs"),
    );
    const hook = NodePath.join(f.project, "tooling/hooks/pre-commit");
    NodeFS.mkdirSync(NodePath.dirname(hook));
    NodeFS.copyFileSync(new URL("./hooks/pre-commit", import.meta.url), hook);
    NodeFS.chmodSync(hook, 0o755);
    const bin = NodePath.join(f.root, "bin");
    NodeFS.mkdirSync(bin);
    const pnpm = NodePath.join(bin, "pnpm");
    f.write(
      bin,
      "pnpm",
      `#!${process.execPath}\nimport { execFileSync } from "node:child_process";\nif (process.argv[2] === "--version") console.log("12.14.0");\nelse { execFileSync("git", ["config", "--local", "core.hooksPath", ".build/t3/.vite-hooks/_"]); process.exitCode = Number(process.env.FIXTURE_INSTALL_EXIT); }\n`,
    );
    NodeFS.chmodSync(pnpm, 0o755);
    for (const code of [0, 7]) {
      const result = NodeChildProcess.spawnSync(
        process.execPath,
        ["tooling/bootstrap.mjs", "setup"],
        {
          cwd: f.project,
          encoding: "utf8",
          env: {
            ...process.env,
            PATH: `${bin}${NodePath.delimiter}${process.env.PATH}`,
            FIXTURE_INSTALL_EXIT: String(code),
          },
        },
      );
      NodeAssert.equal(result.status === 0, code === 0, result.stderr);
      NodeAssert.equal(
        gitAt(f.project, "config", "--local", "--get", "core.hooksPath"),
        "tooling/hooks",
      );
      NodeAssert.equal(
        gitAt(f.project, "config", "--local", "--get", "paperkite.node"),
        process.execPath,
      );
      NodeAssert.equal(gitAt(f.project, "config", "--local", "--get", "paperkite.pnpm"), pnpm);
    }
  },
);

function hookContextFixture(t) {
  const f = fixture(t);
  const gitAt = (cwd, args, env = process.env) =>
    NodeChildProcess.execFileSync("git", ["-C", cwd, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env,
    }).trim();
  gitAt(f.project, ["init", "--quiet"]);
  const vendor = NodePath.join(f.project, "vendor/t3");
  NodeFS.mkdirSync(vendor, { recursive: true });
  gitAt(vendor, ["init", "--quiet", "--separate-git-dir", NodePath.join(f.root, "vendor-git")]);
  const manifest = { engines: { node: process.versions.node }, packageManager: "pnpm@12.14.0" };
  f.write(vendor, "package.json", JSON.stringify(manifest));
  f.write(vendor, "entry.ts", "clean vendor fixture\n");
  gitAt(vendor, ["add", "package.json", "entry.ts"]);
  gitAt(vendor, [
    "-c",
    "user.name=Synthetic Hook Fixture",
    "-c",
    "user.email=hook-fixture@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "synthetic vendor",
  ]);
  gitAt(vendor, ["remote", "add", "origin", f.upstream]);
  const pin = gitAt(vendor, ["rev-parse", "HEAD"]);
  f.write(f.project, "package.json", JSON.stringify(manifest));
  f.write(
    f.project,
    "integration/t3/upstream.json",
    JSON.stringify({ commit: pin, repository: f.upstream }),
  );
  f.write(f.project, "integration/t3/composition.json", JSON.stringify(empty()));
  NodeFS.mkdirSync(NodePath.join(f.project, "tooling"));
  NodeFS.copyFileSync(
    new URL("./bootstrap.mjs", import.meta.url),
    NodePath.join(f.project, "tooling/bootstrap.mjs"),
  );
  gitAt(f.project, ["update-index", "--add", "--cacheinfo", `160000,${pin},vendor/t3`]);
  gitAt(f.project, ["add", "package.json", "integration", "tooling"]);
  f.write(
    f.project,
    ".git/hooks/pre-commit",
    `#!/bin/sh\nexec "${process.execPath}" tooling/bootstrap.mjs verify\n`,
  );
  NodeFS.chmodSync(NodePath.join(f.project, ".git/hooks/pre-commit"), 0o755);
  return { ...f, vendor, gitAt, pin };
}

NodeTest.test(
  "foreign Git checks isolate hook context and still reject dirty, wrong-pin and broken vendors",
  (t) => {
    const f = hookContextFixture(t);
    NodeAssert.equal(NodeFS.statSync(NodePath.join(f.vendor, ".git")).isFile(), true);
    NodeAssert.equal(f.gitAt(f.vendor, ["status", "--porcelain", "--untracked-files=all"]), "");
    const hook = (context = {}) =>
      NodeChildProcess.spawnSync("git", ["hook", "run", "pre-commit"], {
        cwd: f.project,
        encoding: "utf8",
        env: { ...process.env, GIT_INDEX_FILE: ".git/index", ...context },
      });
    const clean = hook();
    NodeAssert.equal(clean.status, 0, clean.stderr);
    const context = { GIT_DIR: NodePath.join(f.project, ".git"), GIT_WORK_TREE: f.project };
    NodeAssert.equal(hook(context).status, 0);
    f.write(f.vendor, "entry.ts", "dirty tracked vendor fixture\n");
    const dirty = hook(context);
    NodeAssert.equal(dirty.status, 1);
    NodeAssert.match(dirty.stderr, /T3 source is modified/);
    f.write(f.vendor, "entry.ts", "clean vendor fixture\n");
    f.write(f.vendor, "unexpected.ts", "untracked vendor fixture\n");
    const untracked = hook();
    NodeAssert.equal(untracked.status, 1);
    NodeAssert.match(untracked.stderr, /T3 source is modified/);
    NodeFS.rmSync(NodePath.join(f.vendor, "unexpected.ts"));
    f.gitAt(f.project, ["update-index", "--cacheinfo", `160000,${"1".repeat(40)},vendor/t3`]);
    const wrongPin = hook();
    NodeAssert.equal(wrongPin.status, 1);
    NodeAssert.match(wrongPin.stderr, /matching vendor\/t3 gitlink/);
    f.gitAt(f.project, ["update-index", "--cacheinfo", `160000,${f.pin},vendor/t3`]);
    const pointer = NodePath.join(f.vendor, ".git");
    NodeFS.writeFileSync(pointer, `gitdir: ${NodePath.join(f.root, "missing-git-directory")}\n`);
    const failedGit = NodeChildProcess.spawnSync("git", ["-C", f.vendor, "rev-parse", "HEAD"], {
      encoding: "utf8",
    });
    NodeAssert.equal(failedGit.status, 128);
    NodeAssert.equal(failedGit.stdout, "");
    NodeAssert.match(
      failedGit.stderr,
      /fatal: (?:not a git repository|gitfile does not point to a valid repository):/i,
    );
    const broken = hook();
    NodeAssert.equal(broken.status, 1);
    NodeAssert.ok(
      broken.stderr.includes(
        `Command failed: git -C ${f.vendor} rev-parse HEAD\n${failedGit.stderr}`,
      ),
      broken.stderr,
    );
  },
);

NodeTest.test(
  "root staged checks and gitlink validation retain the hook's alternate index",
  (t) => {
    const f = hookContextFixture(t);
    const alternate = NodePath.join(f.project, ".git/alternate-index");
    NodeFS.copyFileSync(NodePath.join(f.project, ".git/index"), alternate);
    const env = { ...process.env, GIT_INDEX_FILE: alternate };
    f.write(
      f.project,
      "package.json",
      `${NodeFS.readFileSync(NodePath.join(f.project, "package.json"), "utf8")}\n`,
    );
    f.gitAt(f.project, ["add", "package.json"], env);
    const indexCheck = (environment) =>
      NodeChildProcess.spawnSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          'import { assertIndexMatchesWorkingTree } from "./tooling/bootstrap.mjs"; assertIndexMatchesWorkingTree(process.cwd());',
        ],
        { cwd: f.project, encoding: "utf8", env: environment },
      );
    NodeAssert.equal(indexCheck(env).status, 0);
    const defaultIndex = indexCheck(process.env);
    NodeAssert.notEqual(defaultIndex.status, 0);
    NodeAssert.match(defaultIndex.stderr, /match the index/);
    f.gitAt(f.project, ["update-index", "--cacheinfo", `160000,${"1".repeat(40)},vendor/t3`]);
    const verify = (environment) =>
      NodeChildProcess.spawnSync("git", ["hook", "run", "pre-commit"], {
        cwd: f.project,
        encoding: "utf8",
        env: environment,
      });
    const validAlternate = verify(env);
    NodeAssert.equal(validAlternate.status, 0, validAlternate.stderr);
    const invalidDefault = verify(process.env);
    NodeAssert.equal(invalidDefault.status, 1);
    NodeAssert.match(invalidDefault.stderr, /matching vendor\/t3 gitlink/);
  },
);

function updateFixture(t, next) {
  const f = fixture(t);
  const git = (...args) =>
    NodeChildProcess.execFileSync("git", ["-C", f.upstream, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const commit = () => {
    git("add", ".");
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "fixture",
    );
    return git("rev-parse", "HEAD");
  };
  const base = "first\nsecond\nthird\nfourth\nfifth\n";
  git("init", "--quiet");
  f.write(f.upstream, "entry.ts", base);
  f.write(f.upstream, "native.ts", "native-v1\n");
  f.write(f.upstream, "native.test.ts", "native test\n");
  f.write(f.upstream, "retired.ts", "retired native module\n");
  const from = commit();
  for (const [file, text] of Object.entries(next)) {
    if (text === null) NodeFS.rmSync(NodePath.join(f.upstream, file));
    else f.write(f.upstream, file, text);
  }
  const to = commit();
  f.write(f.project, "replacement.ts", "first\npaperkite\nthird\nfourth\nfifth\n");
  f.write(f.project, "added.ts", "own addition\n");
  const composition = {
    additions: [{ source: "added.ts", target: "new.ts" }],
    overrides: [
      {
        source: "replacement.ts",
        target: "entry.ts",
        reason: "Fixture integration",
        upstreamCommit: from,
        upstreamSha256: NodeCrypto.createHash("sha256").update(base).digest("hex"),
      },
    ],
    removals: [
      {
        target: "retired.ts",
        reason: "Fixture removed Product feature",
        upstreamCommit: from,
        upstreamSha256: NodeCrypto.createHash("sha256")
          .update("retired native module\n")
          .digest("hex"),
      },
    ],
  };
  return { ...f, from, to, composition, git };
}

function addSourceChecks(f) {
  f.write(f.project, "local/session.ts", "session\n");
  f.write(f.project, "local/socket.ts", "socket\n");
  f.write(f.project, "local/session.test.ts", "session test\n");
  f.composition.additions.push({ source: "local", target: "runtime" });
  const test = "runtime/session.test.ts";
  f.composition.sourceChecks = [
    {
      upstream: "native.ts",
      upstreamSha256: NodeCrypto.createHash("sha256").update("native-v1\n").digest("hex"),
      checks: [
        { target: "runtime/session.ts", test, scenario: "Reconnect without replaying writes" },
        { target: "runtime/socket.ts", test, scenario: "Release the old socket" },
      ],
    },
    {
      upstream: "entry.ts",
      upstreamSha256: f.composition.overrides[0].upstreamSha256,
      checks: [
        { target: "new.ts", test: "native.test.ts", scenario: "Keep chat placement on resume" },
      ],
    },
  ];
}

NodeTest.test("a two-pin proposal merges independent edits without applying them", (t) => {
  const f = updateFixture(t, {
    "entry.ts": "first\nsecond\nthird\nupstream\nfifth\n",
    "native.ts": "native-v2\n",
  });
  addSourceChecks(f);
  const plan = planUpstreamUpdate(f.project, f.upstream, f.composition, f.from, f.to);
  NodeAssert.deepEqual(plan.collisions, []);
  NodeAssert.equal(plan.removals[0].status, "unchanged-upstream");
  NodeAssert.equal(plan.removals[0].upstreamCommit, f.to);
  NodeAssert.equal(plan.removals[0].upstreamSha256, f.composition.removals[0].upstreamSha256);
  NodeAssert.equal(plan.overrides[0].status, "merge-proposal");
  NodeAssert.equal(plan.overrides[0].proposal, "first\npaperkite\nthird\nupstream\nfifth\n");
  const [native, overridden] = plan.sourceReviews;
  NodeAssert.equal(native.upstream, "native.ts");
  NodeAssert.equal(native.status, "review-source");
  NodeAssert.deepEqual(native.checks, [
    { ...f.composition.sourceChecks[0].checks[0], source: "local/session.ts" },
    { ...f.composition.sourceChecks[0].checks[1], source: "local/socket.ts" },
  ]);
  NodeAssert.equal(overridden.upstream, "entry.ts");
  NodeAssert.equal(overridden.checks[0].source, "added.ts");
  NodeAssert.equal(
    NodeFS.readFileSync(NodePath.join(f.project, "replacement.ts"), "utf8"),
    "first\npaperkite\nthird\nfourth\nfifth\n",
  );
  NodeAssert.equal(f.git("status", "--porcelain"), "");
  NodeAssert.throws(
    () => applyOverlay(f.project, f.upstream, f.output, f.composition),
    /override drift/,
  );
  const reviewed = {
    ...f.composition,
    overrides: [
      {
        ...f.composition.overrides[0],
        upstreamCommit: f.to,
        upstreamSha256: plan.overrides[0].upstreamSha256,
      },
    ],
  };
  f.write(f.project, "replacement.ts", plan.overrides[0].proposal);
  f.write(f.output, "native.ts", "native-v2\n");
  reviewed.sourceChecks[0].upstreamSha256 = native.upstreamSha256;
  NodeAssert.throws(
    () => applyOverlay(f.project, f.upstream, f.output, reviewed),
    /Source check does not match the base pin: entry.ts/,
  );
  reviewed.sourceChecks[1].upstreamSha256 = overridden.upstreamSha256;
  applyOverlay(f.project, f.upstream, f.output, reviewed);
  NodeAssert.equal(
    NodeFS.readFileSync(NodePath.join(f.output, "entry.ts"), "utf8"),
    "first\npaperkite\nthird\nupstream\nfifth\n",
  );
  NodeAssert.equal(
    NodeFS.readFileSync(NodePath.join(f.output, "native.ts"), "utf8"),
    "native-v2\n",
  );
});

NodeTest.test(
  "a moved upstream source flags both consumers and leaves unchanged sources quiet",
  (t) => {
    const f = updateFixture(t, { "native.ts": null, "moved.ts": "native-v1\n" });
    addSourceChecks(f);
    const plan = (to) => planUpstreamUpdate(f.project, f.upstream, f.composition, f.from, to);
    NodeAssert.deepEqual(plan(f.from).sourceReviews, []);
    const { sourceReviews } = plan(f.to);
    NodeAssert.equal(sourceReviews.length, 1);
    NodeAssert.equal(sourceReviews[0].upstream, "native.ts");
    NodeAssert.equal(sourceReviews[0].upstreamSha256, null);
    NodeAssert.equal(sourceReviews[0].status, "removed-upstream");
    NodeAssert.equal(sourceReviews[0].checks.length, 2);
  },
);

NodeTest.test(
  "source checks reject stale hashes and dangling mappings before replacing output",
  (t) => {
    const f = updateFixture(t, { "another.ts": "unrelated change\n" });
    addSourceChecks(f);
    const [group] = f.composition.sourceChecks;
    const [check] = group.checks;
    f.write(f.output, "old.ts", "last good composition\n");
    f.write(f.project, "unmapped.ts", "not part of the composed workspace\n");
    const apply = (sourceChecks) =>
      applyOverlay(f.project, f.upstream, f.output, { ...f.composition, sourceChecks }, ["old.ts"]);
    const change = (patch) => [{ ...group, checks: [{ ...check, ...patch }] }];
    for (const [invalid, error] of [
      [[{ ...group, upstreamSha256: "0".repeat(64) }], /base pin/],
      [[{ ...group, upstream: "../outside.ts" }], /Unsafe composition path/],
      [[group, group], /Duplicate source checks/],
      [[{ ...group, checks: [] }], /Missing review targets/],
      [[{ ...group, checks: [check, check] }], /distinct Paperkite review target/],
      [change({ target: "unmapped.ts" }), /review target/],
      [change({ scenario: " " }), /review scenario/],
      [change({ test: "missing.test.ts" }), /review test/],
      [change({ test: "retired.ts" }), /review test/],
    ]) {
      NodeAssert.throws(() => apply(invalid), error);
      NodeAssert.throws(
        () =>
          planUpstreamUpdate(
            f.project,
            f.upstream,
            { ...f.composition, sourceChecks: invalid },
            f.from,
            f.to,
          ),
        error,
      );
    }
    NodeAssert.equal(
      NodeFS.readFileSync(NodePath.join(f.output, "old.ts"), "utf8"),
      "last good composition\n",
    );
    apply(f.composition.sourceChecks);
    NodeAssert.equal(NodeFS.existsSync(NodePath.join(f.output, "old.ts")), false);
  },
);

NodeTest.test(
  "the CLI requests a manual check for a native change without an override conflict",
  (t) => {
    const f = hookContextFixture(t);
    const run = (...args) =>
      NodeChildProcess.spawnSync(process.execPath, ["tooling/bootstrap.mjs", ...args], {
        cwd: f.project,
        encoding: "utf8",
      });
    const composition = {
      ...empty(),
      additions: [{ source: "implementation", target: "client" }],
      sourceChecks: [
        {
          upstream: "entry.ts",
          upstreamSha256: NodeCrypto.createHash("sha256")
            .update("clean vendor fixture\n")
            .digest("hex"),
          checks: [
            {
              target: "client/queue.ts",
              test: "client/queue.test.ts",
              scenario: "Stop while queued",
            },
          ],
        },
      ],
    };
    f.write(f.project, "integration/t3/composition.json", JSON.stringify(composition));
    f.write(f.project, "implementation/queue.ts", "local queue\n");
    f.write(f.project, "implementation/queue.test.ts", "test\n");
    f.write(f.vendor, "entry.ts", "new vendor behavior\n");
    f.gitAt(f.vendor, [
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "-qam",
      "update",
    ]);
    const next = f.gitAt(f.vendor, ["rev-parse", "HEAD"]);
    f.gitAt(f.vendor, ["checkout", "--quiet", "--detach", f.pin]);
    const result = run("update-plan", next);
    NodeAssert.equal(result.status, 1, result.stderr);
    NodeAssert.match(result.stdout, /implementation\/queue\.ts/);
    NodeAssert.match(result.stdout, /client\/queue\.test\.ts/);
    const local = NodePath.join(f.project, ".local");
    const [dir] = NodeFS.readdirSync(local);
    const plan = JSON.parse(NodeFS.readFileSync(NodePath.join(local, dir, "plan.json"), "utf8"));
    NodeAssert.equal(plan.sourceReviews[0].checks[0].scenario, "Stop while queued");
    NodeAssert.equal(f.gitAt(f.vendor, ["rev-parse", "HEAD"]), f.pin);
    NodeAssert.equal(run("update-plan", f.pin).status, 0);
    NodeAssert.equal(run("verify").status, 0);
    NodeFS.rmSync(NodePath.join(f.project, "implementation/queue.test.ts"));
    const invalid = run("verify");
    NodeAssert.equal(invalid.status, 1);
    NodeAssert.match(invalid.stderr, /Missing review test/);
  },
);

NodeTest.test("compose rejects stale override pins before touching managed output", (t) => {
  const f = fixture(t);
  const gitAt = (cwd, ...args) =>
    NodeChildProcess.execFileSync("git", ["-C", cwd, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const commit = () => {
    gitAt(f.upstream, "add", ".");
    gitAt(
      f.upstream,
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "--quiet",
      "-m",
      "fixture",
    );
    return gitAt(f.upstream, "rev-parse", "HEAD");
  };
  const manifest = { engines: { node: process.versions.node }, packageManager: "pnpm@12.14.0" };
  gitAt(f.upstream, "init", "--quiet");
  f.write(f.upstream, "package.json", JSON.stringify(manifest));
  f.write(f.upstream, "entry.ts", "unchanged Native source\n");
  const oldPin = commit();
  f.write(f.upstream, "version.txt", "another upstream revision\n");
  const currentPin = commit();
  const vendor = NodePath.join(f.project, "vendor/t3");
  NodeFS.mkdirSync(NodePath.dirname(vendor), { recursive: true });
  NodeChildProcess.execFileSync("git", ["clone", "--quiet", "--no-hardlinks", f.upstream, vendor]);
  gitAt(f.project, "init", "--quiet");
  gitAt(f.project, "update-index", "--add", "--cacheinfo", `160000,${currentPin},vendor/t3`);
  f.write(f.project, "package.json", JSON.stringify(manifest));
  f.write(
    f.project,
    "integration/t3/upstream.json",
    JSON.stringify({ commit: currentPin, repository: f.upstream }),
  );
  f.write(f.project, "replacement.ts", "reviewed integration\n");
  NodeFS.mkdirSync(NodePath.join(f.project, "tooling"));
  NodeFS.copyFileSync(
    new URL("./bootstrap.mjs", import.meta.url),
    NodePath.join(f.project, "tooling/bootstrap.mjs"),
  );
  const marker = JSON.stringify({ commit: currentPin, targets: ["old.ts"], removals: [] });
  f.write(f.project, ".build/t3/.paperkite-composition.json", marker);
  f.write(f.project, ".build/t3/old.ts", "previous Product source\n");
  f.write(f.project, ".build/t3/entry.ts", "previous integration\n");
  const override = {
    source: "replacement.ts",
    target: "entry.ts",
    reason: "Reviewed current integration",
    upstreamCommit: currentPin,
    upstreamSha256: NodeCrypto.createHash("sha256")
      .update("unchanged Native source\n")
      .digest("hex"),
  };
  const compose = (upstreamCommit) => {
    f.write(
      f.project,
      "integration/t3/composition.json",
      JSON.stringify({ additions: [], overrides: [{ ...override, upstreamCommit }] }),
    );
    return NodeChildProcess.spawnSync(process.execPath, ["tooling/bootstrap.mjs", "compose"], {
      cwd: f.project,
      encoding: "utf8",
    });
  };
  for (const pin of [oldPin, "main", undefined]) {
    const result = compose(pin);
    NodeAssert.equal(
      result.status,
      1,
      "matching file bytes do not approve a stale or missing review pin",
    );
    NodeAssert.match(result.stderr, /Override does not match the current pin/);
    NodeAssert.equal(
      NodeFS.readFileSync(NodePath.join(f.project, ".build/t3/old.ts"), "utf8"),
      "previous Product source\n",
    );
    NodeAssert.equal(
      NodeFS.readFileSync(NodePath.join(f.project, ".build/t3/entry.ts"), "utf8"),
      "previous integration\n",
    );
    NodeAssert.equal(
      NodeFS.readFileSync(
        NodePath.join(f.project, ".build/t3/.paperkite-composition.json"),
        "utf8",
      ),
      marker,
    );
  }
  NodeAssert.equal(compose(currentPin).status, 0);
  NodeAssert.equal(
    NodeFS.readFileSync(NodePath.join(f.project, ".build/t3/entry.ts"), "utf8"),
    "reviewed integration\n",
  );
  NodeAssert.equal(NodeFS.existsSync(NodePath.join(f.project, ".build/t3/old.ts")), false);
  NodeAssert.equal(
    NodeFS.readFileSync(NodePath.join(vendor, "entry.ts"), "utf8"),
    "unchanged Native source\n",
  );
  NodeAssert.equal(gitAt(vendor, "status", "--porcelain"), "");
});

NodeTest.test("update proposals expose conflicting edits and new upstream collisions", (t) => {
  const f = updateFixture(t, {
    "entry.ts": "first\nupstream\nthird\nfourth\nfifth\n",
    "new.ts": "upstream addition\n",
    "retired.ts": "changed Native implementation\n",
  });
  const plan = planUpstreamUpdate(f.project, f.upstream, f.composition, f.from, f.to);
  NodeAssert.deepEqual(plan.collisions, ["new.ts"]);
  NodeAssert.equal(plan.removals[0].status, "review-removal");
  NodeAssert.equal(plan.overrides[0].status, "conflict");
  NodeAssert.match(plan.overrides[0].proposal, /<<<<<<< Paperkite/);
  NodeAssert.match(plan.overrides[0].proposal, /paperkite/);
  NodeAssert.match(plan.overrides[0].proposal, /upstream/);
  NodeAssert.equal(f.git("status", "--porcelain"), "");
});

NodeTest.test("removed upstream files and unreviewed base pins cannot be silently adopted", (t) => {
  const f = updateFixture(t, { "entry.ts": null, "retired.ts": null });
  const plan = planUpstreamUpdate(f.project, f.upstream, f.composition, f.from, f.to);
  NodeAssert.equal(plan.removals[0].status, "removed-upstream");
  NodeAssert.equal(plan.removals[0].upstreamSha256, null);
  NodeAssert.equal(plan.overrides[0].status, "removed-upstream");
  NodeAssert.equal(plan.overrides[0].proposal, null);
  const wrongBase = {
    ...f.composition,
    overrides: [{ ...f.composition.overrides[0], upstreamSha256: "0".repeat(64) }],
  };
  NodeAssert.throws(
    () => planUpstreamUpdate(f.project, f.upstream, wrongBase, f.from, f.to),
    /base pin/,
  );
  NodeAssert.throws(
    () => planUpstreamUpdate(f.project, f.upstream, f.composition, f.from, "main"),
    /full commit SHAs/,
  );
});

NodeTest.test(
  "adding product sources preserves upstream bytes and removes retired product sources",
  (t) => {
    const { project, upstream, output, write } = fixture(t);
    write(upstream, "apps/web/native.ts", "native");
    write(output, "apps/web/native.ts", "native");
    write(project, "apps/web/page.ts", "product");
    const composition = { additions: [{ source: "apps/web", target: "apps/web" }], overrides: [] };
    const previous = applyOverlay(project, upstream, output, composition);
    NodeAssert.equal(
      NodeFS.readFileSync(NodePath.join(output, "apps/web/page.ts"), "utf8"),
      "product",
    );
    applyOverlay(project, upstream, output, empty(), previous);
    NodeAssert.equal(NodeFS.existsSync(NodePath.join(output, "apps/web/page.ts")), false);
    NodeAssert.equal(
      NodeFS.readFileSync(NodePath.join(output, "apps/web/native.ts"), "utf8"),
      "native",
    );
    NodeAssert.deepEqual(NodeFS.readdirSync(NodePath.join(upstream, "apps/web")), ["native.ts"]);
  },
);

NodeTest.test("recomposition leaves unchanged additions and overrides untouched", (t) => {
  const { project, upstream, output, write } = fixture(t);
  write(project, "package.json", '{"name":"fixture"}');
  write(project, "replacement.ts", "replacement");
  write(upstream, "entry.ts", "abc");
  const composition = {
    additions: [{ source: "package.json", target: "package.json" }],
    overrides: [
      {
        source: "replacement.ts",
        target: "entry.ts",
        reason: "Fixture integration boundary",
        upstreamSha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
      },
    ],
  };
  const previous = applyOverlay(project, upstream, output, composition);
  const baseline = 946684800;
  for (const target of previous)
    NodeFS.utimesSync(NodePath.join(output, target), baseline, baseline);
  applyOverlay(project, upstream, output, composition, previous);
  for (const target of previous) {
    NodeAssert.equal(NodeFS.statSync(NodePath.join(output, target)).mtimeMs, baseline * 1000);
  }
  write(project, "replacement.ts", "changed integration");
  applyOverlay(project, upstream, output, composition, previous);
  NodeAssert.equal(
    NodeFS.readFileSync(NodePath.join(output, "entry.ts"), "utf8"),
    "changed integration",
  );
  NodeAssert.equal(NodeFS.statSync(NodePath.join(output, "package.json")).mtimeMs, baseline * 1000);
});

NodeTest.test("an unapproved collision fails before deleting the previous product source", (t) => {
  const { project, upstream, output, write } = fixture(t);
  write(upstream, "entry.ts", "native");
  write(project, "replacement.ts", "replacement");
  write(output, "old.ts", "keep on failure");
  const composition = {
    additions: [{ source: "replacement.ts", target: "entry.ts" }],
    overrides: [],
  };
  NodeAssert.throws(
    () => applyOverlay(project, upstream, output, composition, ["old.ts"]),
    /overwrite upstream/,
  );
  NodeAssert.equal(NodeFS.readFileSync(NodePath.join(output, "old.ts"), "utf8"), "keep on failure");
});

NodeTest.test(
  "explicit overrides require the reviewed upstream bytes and restore them when retired",
  (t) => {
    const { project, upstream, output, write } = fixture(t);
    write(upstream, "entry.ts", "abc");
    write(output, "entry.ts", "abc");
    write(project, "replacement.ts", "replacement");
    const composition = {
      additions: [],
      overrides: [
        {
          source: "replacement.ts",
          target: "entry.ts",
          reason: "Fixture integration boundary",
          upstreamSha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        },
      ],
    };
    const previous = applyOverlay(project, upstream, output, composition);
    NodeAssert.equal(NodeFS.readFileSync(NodePath.join(output, "entry.ts"), "utf8"), "replacement");
    applyOverlay(project, upstream, output, empty(), previous);
    NodeAssert.equal(NodeFS.readFileSync(NodePath.join(output, "entry.ts"), "utf8"), "abc");
    write(upstream, "entry.ts", "new upstream");
    NodeAssert.throws(() => planOverlay(project, upstream, composition), /override drift/);
    NodeAssert.equal(
      NodeFS.readFileSync(NodePath.join(upstream, "entry.ts"), "utf8"),
      "new upstream",
    );
  },
);

NodeTest.test("duplicate destinations and undocumented overrides are rejected", (t) => {
  const { project, upstream, write } = fixture(t);
  write(project, "one.ts", "one");
  write(project, "two.ts", "two");
  NodeAssert.throws(
    () =>
      planOverlay(project, upstream, {
        additions: [
          { source: "one.ts", target: "page.ts" },
          { source: "two.ts", target: "page.ts" },
        ],
        overrides: [],
      }),
    /Duplicate or overlapping target/,
  );
  NodeAssert.throws(
    () =>
      planOverlay(project, upstream, {
        additions: [
          { source: "one.ts", target: "nested" },
          { source: "two.ts", target: "nested/file.ts" },
        ],
        overrides: [],
      }),
    /Duplicate or overlapping target/,
  );
  NodeAssert.throws(
    () =>
      planOverlay(project, upstream, {
        additions: [],
        overrides: [{ source: "one.ts", target: "entry.ts" }],
      }),
    /reason and upstream SHA-256/,
  );
});

NodeTest.test("composition cannot reach Git metadata, secrets or paths outside its root", (t) => {
  const { root } = fixture(t);
  for (const relative of [
    "../outside",
    "/tmp/outside",
    "C:/outside",
    "apps/../../outside",
    "apps\\outside",
    ".git/config",
    ".env",
    ".env.local",
    "node_modules/entry",
  ]) {
    NodeAssert.throws(() => safePath(root, relative), /Unsafe composition path/, relative);
  }
});

NodeTest.test(
  "source and destination symlinks cannot redirect composition outside the build tree",
  (t) => {
    const { root, project, upstream, output, write } = fixture(t);
    write(root, "outside/file.ts", "untouched");
    NodeFS.symlinkSync(NodePath.join(root, "outside"), NodePath.join(project, "linked"), "dir");
    NodeAssert.throws(
      () =>
        planOverlay(project, upstream, {
          additions: [{ source: "linked", target: "page" }],
          overrides: [],
        }),
      /symlinks/,
    );
    write(project, "page.ts", "product");
    NodeFS.symlinkSync(NodePath.join(root, "outside"), NodePath.join(output, "linked"), "dir");
    NodeAssert.throws(
      () =>
        applyOverlay(project, upstream, output, {
          additions: [{ source: "page.ts", target: "linked/file.ts" }],
          overrides: [],
        }),
      /symlinks/,
    );
    NodeAssert.equal(
      NodeFS.readFileSync(NodePath.join(root, "outside/file.ts"), "utf8"),
      "untouched",
    );
  },
);
