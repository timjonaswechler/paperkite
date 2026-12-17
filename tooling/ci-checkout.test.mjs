import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";
import * as NodeURL from "node:url";

const publicUrl = "https://github.com/pingdotgg/t3code.git";
const sentinel = "AUTHORIZATION: basic SYNTHETIC-CI-REGRESSION-ONLY";
const authKey = "http.https://github.com/.extraheader";
const realGit = NodeChildProcess.execFileSync("/usr/bin/which", ["git"], {
  encoding: "utf8",
}).trim();
const action = NodeURL.fileURLToPath(new URL("./ci-vendor/index.mjs", import.meta.url));
const workflow = NodeFS.readFileSync(
  new URL("../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);

function fixture(t) {
  const root = NodeFS.realpathSync(
    NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "paperkite-ci-checkout-")),
  );
  t.after(() => NodeFS.rmSync(root, { recursive: true, force: true }));
  const project = NodePath.join(root, "project");
  const upstream = NodePath.join(root, "upstream");
  const runner = NodePath.join(root, "runner");
  const bin = NodePath.join(root, "bin");
  for (const dir of [project, upstream, runner, bin]) NodeFS.mkdirSync(dir);
  const isolation = Object.fromEntries(
    Object.entries({
      TMPDIR: "tmp",
      TMP: "tmp",
      TEMP: "tmp",
      XDG_CONFIG_HOME: "config",
      XDG_CACHE_HOME: "cache",
      XDG_DATA_HOME: "data",
      USERPROFILE: "profile",
      CODEX_HOME: "codex",
      CLAUDE_CONFIG_DIR: "claude",
    }).map(([key, name]) => [key, NodePath.join(runner, name)]),
  );
  for (const dir of new Set(Object.values(isolation))) NodeFS.mkdirSync(dir);
  Object.assign(isolation, {
    COREPACK_ENABLE_NETWORK: "0",
    VP_REMOTE_CACHE: "off",
    VP_REMOTE_CACHE_URL: "",
    NPM_CONFIG_OFFLINE: "true",
    npm_config_offline: "true",
    npm_config_verify_deps_before_run: "error",
    pnpm_config_verify_deps_before_run: "error",
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1",
  });
  // Only an explicitly selected, already active preload in the controlled temp root may cross.
  const startup = process.env.PAPERKITE_CI_TEST_NODE_OPTIONS;
  if (startup) {
    const preload = startup.slice("--require=".length);
    NodeAssert.equal(startup, `--require=${preload}`);
    NodeAssert.equal(startup, process.env.NODE_OPTIONS);
    NodeAssert.equal(NodeFS.realpathSync(preload), preload);
    NodeAssert.ok(preload.startsWith(`${NodeFS.realpathSync(NodeOS.tmpdir())}${NodePath.sep}`));
    NodeAssert.ok(NodeModule.createRequire(import.meta.url).cache[preload]);
    isolation.NODE_OPTIONS = startup;
  }
  const env = {
    ...isolation,
    PATH: process.env.PATH,
    HOME: runner,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
  };
  const run = (cwd, ...args) =>
    NodeChildProcess.spawnSync(realGit, args, { cwd, env, encoding: "utf8" });
  const git = (cwd, ...args) => {
    const result = run(cwd, ...args);
    NodeAssert.equal(result.status, 0, `${args.join(" ")}: ${result.stderr}`);
    return result.stdout.trim();
  };
  const write = (file, content) => {
    NodeFS.mkdirSync(NodePath.dirname(file), { recursive: true });
    NodeFS.writeFileSync(file, content);
  };
  const commit = (cwd) => {
    git(
      cwd,
      "-c",
      "user.name=CI fixture",
      "-c",
      "user.email=ci@example.invalid",
      "commit",
      "-qm",
      "fixture",
    );
    return git(cwd, "rev-parse", "HEAD");
  };
  git(upstream, "init", "-q");
  write(NodePath.join(upstream, "source.txt"), "pinned vendor fixture\n");
  git(upstream, "add", ".");
  const reference = commit(upstream);
  // Match the native metadata conflict: nested gitlinks, embedded mapping, no root .gitmodules.
  write(
    NodePath.join(upstream, ".repos/alchemy-effect/.gitmodules"),
    '[submodule "distilled"]\npath = submodules/distilled\nurl = https://example.invalid/distilled\n' +
      '[submodule "floci"]\npath = submodules/floci\nurl = https://example.invalid/floci\n',
  );
  git(upstream, "add", ".");
  for (const name of ["distilled", "floci"]) {
    git(
      upstream,
      "update-index",
      "--add",
      "--cacheinfo",
      `160000,${reference},.repos/alchemy-effect/submodules/${name}`,
    );
  }
  const pin = { repository: publicUrl, commit: commit(upstream) };
  git(project, "init", "-q");
  write(
    NodePath.join(project, ".gitmodules"),
    `[submodule "vendor/t3"]\npath = vendor/t3\nurl = ${publicUrl}\n`,
  );
  const pinFile = NodePath.join(project, "integration/t3/upstream.json");
  write(pinFile, JSON.stringify(pin));
  git(project, "add", ".");
  git(project, "update-index", "--add", "--cacheinfo", `160000,${pin.commit},vendor/t3`);
  commit(project);
  const state = NodePath.join(runner, "state");
  write(state, "");
  const log = NodePath.join(runner, "git.jsonl");
  // Offline transport only: run real Git, rewrite only the approved URL in this disposable fixture.
  write(
    NodePath.join(bin, "git.mjs"),
    `#!${process.execPath}\n` +
      `import fs from 'node:fs'; import cp from 'node:child_process';\n` +
      `const args = process.argv.slice(2); const fetching = args.includes('update');\n` +
      `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({args,env:process.env})+'\\n');\n` +
      `const extra = fetching ? ['-c', ${JSON.stringify(`url.file://${upstream}.insteadOf=${publicUrl}`)}, '-c', 'protocol.file.allow=always'] : [];\n` +
      `const result = cp.spawnSync(${JSON.stringify(realGit)}, [...extra,...args], {env:process.env,stdio:'inherit'});\n` +
      `process.exit(result.status ?? 1);\n`,
  );
  // The real action intentionally strips its Git environment; restore only fixture isolation
  // before the shim's Node interpreter starts, without restoring authentication inputs.
  const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
  write(
    NodePath.join(bin, "git"),
    "#!/bin/sh\n" +
      Object.entries(isolation)
        .map(([key, value]) => `export ${key}=${quote(value)}\n`)
        .join("") +
      `exec ${quote(process.execPath)} ${quote(NodePath.join(bin, "git.mjs"))} "$@"\n`,
  );
  NodeFS.chmodSync(NodePath.join(bin, "git"), 0o755);
  const actionEnv = {
    ...env,
    PATH: `${bin}${NodePath.delimiter}${env.PATH}`,
    GITHUB_WORKSPACE: project,
    RUNNER_TEMP: runner,
    GITHUB_STATE: state,
    GITHUB_TOKEN: "SYNTHETIC-ENV-TOKEN",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: authKey,
    GIT_CONFIG_VALUE_0: sentinel,
  };
  const invoke = (post = false) =>
    NodeChildProcess.spawnSync(process.execPath, [action], {
      cwd: project,
      env: {
        ...actionEnv,
        ...(post
          ? Object.fromEntries(
              NodeFS.readFileSync(state, "utf8")
                .trim()
                .split("\n")
                .filter(Boolean)
                .map((line) => {
                  const [key, value] = line.split("=");
                  return [`STATE_${key}`, value];
                }),
            )
          : {}),
      },
      encoding: "utf8",
    });
  const fetch = () =>
    git(
      project,
      "-c",
      `url.file://${upstream}.insteadOf=${publicUrl}`,
      "-c",
      "protocol.file.allow=always",
      "submodule",
      "update",
      "--init",
      "--",
      "vendor/t3",
    );
  const vendor = NodePath.join(project, "vendor/t3");
  return {
    root,
    project,
    upstream,
    runner,
    bin,
    env,
    pin,
    pinFile,
    state,
    log,
    git,
    run,
    write,
    invoke,
    fetch,
    vendor,
  };
}

// Relevant Git operations from actions/checkout@d23441a... git-auth-helper.ts:
// removeSsh -> removeSubmoduleGitConfig; removeToken -> headers, recursive configs, includes.
// Both getSource's finally (persist-credentials:false) and cleanup's post invoke removeAuth.
function checkoutRemoveAuth(f) {
  const foreach = f.run(
    f.project,
    "submodule",
    "foreach",
    "--recursive",
    'sh -c "git config --local --name-only --get-regexp core\\.sshCommand && git config --local --unset-all core.sshCommand || :"',
  );
  if (foreach.status !== 0) return foreach;
  f.run(f.project, "config", "--local", "--unset-all", authKey);
  const headers = f.run(
    f.project,
    "submodule",
    "foreach",
    "--recursive",
    `sh -c "git config --local --name-only --get-regexp 'http\\.https://github\\.com/\\.extraheader' && git config --local --unset-all '${authKey}' || :"`,
  );
  if (headers.status !== 0) return headers;
  const include = `includeIf.gitdir:${f.project}/.git.path`;
  f.run(f.project, "config", "--local", "--unset-all", include);
  NodeFS.rmSync(NodePath.join(f.runner, "git-credentials-0000-0000.config"), { force: true });
  return f.run(
    f.project,
    "submodule",
    "foreach",
    "--recursive",
    "git config --local --show-origin --name-only --get-regexp remote.origin.url",
  );
}
function configureRootAuth(f) {
  const credentials = NodePath.join(f.runner, "git-credentials-0000-0000.config");
  f.git(f.project, "config", "--file", credentials, authKey, sentinel);
  f.git(f.project, "config", "--local", `includeIf.gitdir:${f.project}/.git.path`, credentials);
  NodeAssert.equal(f.git(f.project, "config", "--get", authKey), sentinel);
}

NodeTest.test(
  "original nonrecursive vendor fetch makes checkout recursive auth cleanup fail with Git 128",
  (t) => {
    const f = fixture(t);
    NodeAssert.equal(checkoutRemoveAuth(f).status, 0);
    configureRootAuth(f);
    f.fetch();
    const failed = checkoutRemoveAuth(f);
    NodeAssert.equal(failed.status, 128);
    NodeAssert.match(failed.stderr, /No url found for submodule path .*distilled.* in .gitmodules/);
    t.diagnostic(`Original checkout cleanup exit ${failed.status}: ${failed.stderr.trim()}`);
    NodeAssert.equal(f.git(f.vendor, "rev-parse", "HEAD"), f.pin.commit);
    NodeAssert.equal(NodeFS.existsSync(NodePath.join(f.vendor, ".gitmodules")), false);
  },
);

NodeTest.test(
  "both actual workflow checkouts reach the public helper and its earlier LIFO post before root auth cleanup",
  (t) => {
    const checkouts = [
      ...workflow.matchAll(
        /- uses: actions\/checkout@([^\n]+)\n\s+with:\n\s+submodules: (\w+)\n\s+persist-credentials: (\w+)([\s\S]*?)(?=      - uses: pnpm\/action-setup)/g,
      ),
    ];
    NodeAssert.equal(checkouts.length, 2);
    const metadata = NodeFS.readFileSync(
      new URL("./ci-vendor/action.yml", import.meta.url),
      "utf8",
    );
    NodeAssert.match(
      metadata,
      /using: node24\n  main: index.mjs\n  post: index.mjs\n  post-if: always\(\)/,
    );
    for (const checkout of checkouts) {
      NodeAssert.equal(checkout[1], "d23441a48e516b6c34aea4fa41551a30e30af803");
      NodeAssert.equal(
        checkout[2],
        "false",
        "root checkout must finish auth cleanup before vendor initialization",
      );
      NodeAssert.equal(checkout[3], "false");
      NodeAssert.match(checkout[4], /- uses: \.\/tooling\/ci-vendor/);
      const f = fixture(t);
      configureRootAuth(f);
      NodeAssert.equal(checkoutRemoveAuth(f).status, 0, "root MAIN finally");
      const main = f.invoke();
      NodeAssert.equal(main.status, 0, main.stderr);
      NodeAssert.equal(NodeFS.readFileSync(f.state, "utf8"), "isPost=true\nvendorCheckout=true\n");
      NodeAssert.equal(f.git(f.vendor, "rev-parse", "HEAD"), f.pin.commit);
      NodeAssert.equal(f.git(f.vendor, "remote", "get-url", "origin"), publicUrl);
      NodeAssert.equal(f.git(f.vendor, "status", "--porcelain"), "");
      NodeAssert.equal(
        NodeFS.readFileSync(NodePath.join(f.vendor, "source.txt"), "utf8"),
        "pinned vendor fixture\n",
      );
      NodeAssert.equal(f.run(f.vendor, "config", "--get", authKey).status, 1);
      for (const name of ["distilled", "floci"]) {
        NodeAssert.equal(
          NodeFS.existsSync(
            NodePath.join(f.vendor, `.repos/alchemy-effect/submodules/${name}/.git`),
          ),
          false,
        );
      }
      const commands = NodeFS.readFileSync(f.log, "utf8").trim().split("\n").map(JSON.parse);
      const fetches = commands.filter((entry) => entry.args.includes("update"));
      NodeAssert.equal(fetches.length, 1);
      NodeAssert.equal(fetches[0].args.includes("--recursive"), false);
      NodeAssert.deepEqual(fetches[0].args.slice(-2), ["--", "vendor/t3"]);
      NodeAssert.equal(fetches[0].env.GITHUB_TOKEN, undefined);
      NodeAssert.equal(fetches[0].env.GIT_CONFIG_COUNT, undefined);
      NodeAssert.equal(fetches[0].env.GIT_CONFIG_GLOBAL, "/dev/null");
      NodeAssert.equal(f.run(f.project, "config", "--get", authKey).status, 1);
      const post = f.invoke(true);
      NodeAssert.equal(post.status, 0, post.stderr);
      NodeAssert.equal(NodeFS.existsSync(NodePath.join(f.vendor, ".git")), false);
      NodeAssert.equal(checkoutRemoveAuth(f).status, 0, "root POST after helper POST");
    }
  },
);

NodeTest.test(
  "public helper rejects pin, URL, inherited auth and preexisting vendor inputs before fetching",
  (t) => {
    const cases = [
      [
        "pin",
        (f) => f.write(f.pinFile, JSON.stringify({ ...f.pin, commit: "0".repeat(40) })),
        /gitlink/,
      ],
      [
        "URL",
        (f) =>
          f.write(
            f.pinFile,
            JSON.stringify({ ...f.pin, repository: "https://example.invalid/evil.git" }),
          ),
        /public T3 pin/,
      ],
      [
        "gitmodules",
        (f) =>
          f.git(
            f.project,
            "config",
            "--file",
            ".gitmodules",
            "submodule.vendor/t3.url",
            "https://example.invalid/evil.git",
          ),
        /metadata/,
      ],
      ["auth", (f) => configureRootAuth(f), /inherited Git authentication/],
      [
        "rewrite",
        (f) => f.git(f.project, "config", "url.https://example.invalid/.insteadOf", publicUrl),
        /URL rewriting/,
      ],
      [
        "dirty",
        (f) => f.write(NodePath.join(f.vendor, "source.txt"), "do not delete"),
        /empty destination/,
      ],
      [
        "module reuse",
        (f) =>
          NodeFS.mkdirSync(NodePath.join(f.project, ".git/modules/vendor/t3"), { recursive: true }),
        /fresh module metadata/,
      ],
    ];
    for (const [name, change, error] of cases) {
      const f = fixture(t);
      change(f);
      const result = f.invoke();
      NodeAssert.equal(result.status, 1, name);
      NodeAssert.match(result.stderr, error);
      NodeAssert.equal(NodeFS.readFileSync(f.state, "utf8"), "isPost=true\n", name);
      NodeAssert.equal(
        f.invoke(true).status,
        0,
        "precondition failure post must not reacquire the vendor",
      );
      NodeAssert.equal(
        NodeFS.existsSync(f.log) && NodeFS.readFileSync(f.log, "utf8").includes('"update"'),
        false,
        name,
      );
    }
  },
);

NodeTest.test(
  "public helper propagates real Git fetch errors and retains post ownership after partial initialization",
  (t) => {
    const f = fixture(t);
    NodeFS.rmSync(NodePath.join(f.upstream, ".git"), { recursive: true });
    const result = f.invoke();
    NodeAssert.equal(result.status, 1);
    NodeAssert.match(result.stderr, /Command failed: git/);
    NodeAssert.equal(NodeFS.readFileSync(f.state, "utf8"), "isPost=true\nvendorCheckout=true\n");
    const post = f.invoke(true);
    NodeAssert.equal(post.status, 0, post.stderr);
    NodeAssert.equal(checkoutRemoveAuth(f).status, 0);
  },
);

NodeTest.test(
  "public helper post fails closed on a real Git error rather than suppressing cleanup",
  (t) => {
    const f = fixture(t);
    const main = f.invoke();
    NodeAssert.equal(main.status, 0, main.stderr);
    f.write(NodePath.join(f.project, ".gitmodules"), "malformed metadata");
    const post = f.invoke(true);
    NodeAssert.equal(post.status, 1);
    NodeAssert.match(post.stderr, /Command failed: git submodule deinit/);
  },
);

NodeTest.test(
  "existing vendor pin, origin and dirty guards remain effective after public acquisition",
  (t) => {
    const f = fixture(t);
    const main = f.invoke();
    NodeAssert.equal(main.status, 0, main.stderr);
    // Exercise the existing bootstrap verifier in fixture data, never in the agent checkout.
    for (const [file, content] of [
      [
        "tooling/bootstrap.mjs",
        NodeFS.readFileSync(new URL("./bootstrap.mjs", import.meta.url), "utf8"),
      ],
      [
        "package.json",
        JSON.stringify({ engines: { node: "26.13.1" }, packageManager: "pnpm@12.14.0" }),
      ],
      ["integration/t3/composition.json", JSON.stringify({ additions: [], overrides: [] })],
      [
        "vendor/t3/package.json",
        JSON.stringify({ engines: { node: "26.13.1" }, packageManager: "pnpm@12.14.0" }),
      ],
    ])
      f.write(NodePath.join(f.project, file), content);
    f.git(f.vendor, "add", "package.json");
    f.git(
      f.vendor,
      "-c",
      "user.name=CI fixture",
      "-c",
      "user.email=ci@example.invalid",
      "commit",
      "-qm",
      "toolchain",
    );
    const pin = { ...f.pin, commit: f.git(f.vendor, "rev-parse", "HEAD") };
    f.write(f.pinFile, JSON.stringify(pin));
    f.git(f.project, "update-index", "--cacheinfo", `160000,${pin.commit},vendor/t3`);
    const verify = () =>
      NodeChildProcess.spawnSync(process.execPath, ["tooling/bootstrap.mjs", "verify"], {
        cwd: f.project,
        env: f.env,
        encoding: "utf8",
      });
    NodeAssert.equal(verify().status, 0);
    f.git(f.vendor, "remote", "set-url", "origin", "https://example.invalid/evil.git");
    NodeAssert.match(verify().stderr, /origin does not match/);
    f.git(f.vendor, "remote", "set-url", "origin", publicUrl);
    f.write(NodePath.join(f.vendor, "source.txt"), "dirty vendor");
    NodeAssert.match(verify().stderr, /source is modified/);
    f.write(f.pinFile, JSON.stringify({ ...pin, commit: "0".repeat(40) }));
    NodeAssert.match(verify().stderr, /checkout does not match/);
  },
);

NodeTest.test(
  "public acquisition rejects wrong origin, invalid Git metadata and synthetic vendor auth after Git fetch",
  (t) => {
    for (const [name, args, expected] of [
      [
        "origin",
        ["remote", "set-url", "origin", "https://example.invalid/evil.git"],
        /clean approved pin and origin/,
      ],
      ["metadata", ["config", "core.bare", "true"], /Command failed: git/],
      [
        "auth",
        ["config", authKey, sentinel],
        /authentication or URL rewriting in the public vendor/,
      ],
    ]) {
      const f = fixture(t);
      const shim = NodePath.join(f.bin, "git.mjs");
      const inject = `if (fetching && result.status === 0) cp.execFileSync(${JSON.stringify(realGit)}, ${JSON.stringify(["-C", f.vendor, ...args])}, {env:process.env});\n`;
      f.write(
        shim,
        NodeFS.readFileSync(shim, "utf8").replace(
          "process.exit(result.status ?? 1);",
          inject + "process.exit(result.status ?? 1);",
        ),
      );
      const main = f.invoke();
      NodeAssert.equal(main.status, 1, name);
      NodeAssert.match(main.stderr, expected);
      NodeAssert.equal(NodeFS.readFileSync(f.state, "utf8"), "isPost=true\nvendorCheckout=true\n");
      if (name === "metadata") f.git(f.vendor, "config", "core.bare", "false");
      NodeAssert.equal(f.invoke(true).status, 0);
      NodeAssert.equal(checkoutRemoveAuth(f).status, 0);
    }
  },
);
