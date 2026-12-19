// Dependency-free composition must run before the T3 workspace can be installed.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import * as NodeChildProcess from "node:child_process";
import * as NodeURL from "node:url";

const root = NodeURL.fileURLToPath(new URL("../", import.meta.url));
const json = (file) => JSON.parse(NodeFS.readFileSync(file, "utf8"));
const digest = (bytes) => NodeCrypto.createHash("sha256").update(bytes).digest("hex");
const git = (cwd, ...args) =>
  NodeChildProcess.execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    env: gitEnvironment(cwd),
  });

function gitEnvironment(cwd) {
  if (NodePath.resolve(cwd) === NodePath.resolve(root)) return process.env;
  // Git hooks export repository-local context, including a possibly relative index path.
  const env = { ...process.env };
  for (const key of git(root, "rev-parse", "--local-env-vars").trim().split(/\r?\n/)) {
    delete env[key];
  }
  return env;
}

export function safePath(base, relative) {
  if (
    typeof relative !== "string" ||
    relative === "" ||
    relative.includes("\\") ||
    NodePath.posix.isAbsolute(relative) ||
    NodePath.win32.isAbsolute(relative) ||
    relative
      .split("/")
      .some((part) => ["", ".", "..", ".git", "node_modules", ".env"].includes(part)) ||
    relative.split("/").some((part) => part.startsWith(".env."))
  ) {
    throw new Error(`Unsafe composition path: ${relative}`);
  }
  let current = base;
  for (const part of ["", ...relative.split("/")]) {
    current = NodePath.join(current, part);
    if (NodeFS.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error(`Composition cannot traverse symlinks: ${relative}`);
    }
  }
  return current;
}

function filesAt(base, relative) {
  const file = safePath(base, relative);
  if (!NodeFS.statSync(file).isDirectory()) return [relative];
  return NodeFS.readdirSync(file)
    .sort()
    .flatMap((name) => filesAt(base, `${relative}/${name}`));
}

// A clean merge at the old T3 path says nothing about code moved into another module.
function resolveSourceChecks(project, composition, sources, readOriginal) {
  const seen = new Set();
  const { sourceChecks = [] } = composition;
  if (!Array.isArray(sourceChecks)) throw new Error("Expected an array of source checks.");
  return sourceChecks.map(({ upstream, upstreamSha256, checks }) => {
    safePath(project, upstream);
    if (seen.has(upstream)) throw new Error(`Duplicate source checks for ${upstream}`);
    seen.add(upstream);
    const base = readOriginal(upstream);
    if (!base || digest(base) !== upstreamSha256) {
      throw new Error(`Source check does not match the base pin: ${upstream}`);
    }
    if (!Array.isArray(checks) || !checks.length) {
      throw new Error(`Missing review targets for ${upstream}`);
    }
    const targets = new Set();
    const resolved = checks.map(({ target, test, scenario }) => {
      const source = sources.get(target);
      if (!source || target === upstream || targets.has(target)) {
        throw new Error(`Expected a distinct Paperkite review target for ${upstream}: ${target}`);
      }
      targets.add(target);
      safePath(project, test);
      if (
        !sources.has(test) &&
        (composition.removals?.some((item) => item.target === test) || !readOriginal(test))
      ) {
        throw new Error(`Missing review test for ${target}: ${test}`);
      }
      if (typeof scenario !== "string" || !scenario.trim()) {
        throw new Error(`Missing review scenario for ${target}`);
      }
      return { source, target, test, scenario };
    });
    return { upstream, upstreamSha256, checks: resolved };
  });
}

export function planRemovals(upstream, composition) {
  const targets = new Set();
  return (composition.removals ?? []).map((item) => {
    if (
      typeof item.reason !== "string" ||
      !item.reason.trim() ||
      !/^[a-f0-9]{40}$/.test(item.upstreamCommit ?? "") ||
      !/^[a-f0-9]{64}$/.test(item.upstreamSha256 ?? "")
    ) {
      throw new Error(`Removal needs a reason, upstream commit and SHA-256: ${item.target}`);
    }
    const original = safePath(upstream, item.target);
    if (targets.has(item.target)) throw new Error(`Duplicate removal: ${item.target}`);
    targets.add(item.target);
    if (!NodeFS.statSync(original, { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`A removal must name exactly one upstream file: ${item.target}`);
    }
    const hash = digest(NodeFS.readFileSync(original));
    if (hash !== item.upstreamSha256) throw new Error(`Upstream removal drift: ${item.target}`);
    return item.target;
  });
}

export function planOverlay(project, upstream, composition) {
  const entries = [];
  const targets = new Map();
  for (const item of [...composition.additions, ...composition.overrides]) {
    const replacing = composition.overrides.includes(item);
    if (replacing && (!item.reason || !/^[a-f0-9]{64}$/.test(item.upstreamSha256))) {
      throw new Error(`Override needs a reason and upstream SHA-256: ${item.target}`);
    }
    const source = safePath(project, item.source);
    for (const sourceName of filesAt(project, item.source)) {
      const suffix = NodePath.relative(source, safePath(project, sourceName));
      const targetName = suffix
        ? `${item.target}/${suffix.split(NodePath.sep).join("/")}`
        : item.target;
      const original = safePath(upstream, targetName);
      if (
        [...targets.keys()].some(
          (target) =>
            target === targetName ||
            target.startsWith(`${targetName}/`) ||
            targetName.startsWith(`${target}/`),
        )
      ) {
        throw new Error(`Duplicate or overlapping target: ${targetName}`);
      }
      targets.set(targetName, sourceName);
      if (replacing) {
        if (suffix || !NodeFS.existsSync(original) || !NodeFS.statSync(original).isFile()) {
          throw new Error(`An override must replace exactly one upstream file: ${targetName}`);
        }
        const hash = digest(NodeFS.readFileSync(original));
        if (hash !== item.upstreamSha256) throw new Error(`Upstream override drift: ${targetName}`);
      } else if (NodeFS.existsSync(original)) {
        throw new Error(`Addition would overwrite upstream: ${targetName}`);
      }
      entries.push({ source: safePath(project, sourceName), target: targetName });
    }
  }
  for (const target of planRemovals(upstream, composition)) {
    if (
      [...targets.keys()].some(
        (entry) =>
          entry === target || entry.startsWith(`${target}/`) || target.startsWith(`${entry}/`),
      )
    ) {
      throw new Error(`Removal overlaps an overlay target: ${target}`);
    }
  }
  resolveSourceChecks(project, composition, targets, (file) => {
    const path = safePath(upstream, file);
    return NodeFS.statSync(path, { throwIfNoEntry: false })?.isFile()
      ? NodeFS.readFileSync(path)
      : null;
  });
  return entries;
}

function copyIfChanged(source, destination) {
  const content = NodeFS.readFileSync(source);
  if (NodeFS.existsSync(destination) && content.equals(NodeFS.readFileSync(destination))) return;
  NodeFS.copyFileSync(source, destination);
}

export function applyOverlay(
  project,
  upstream,
  output,
  composition,
  previous = [],
  previousRemovals = [],
) {
  const entries = planOverlay(project, upstream, composition);
  const removals = new Set(planRemovals(upstream, composition));
  // Validate every destination before removing any old product source.
  for (const target of [
    ...previous,
    ...previousRemovals,
    ...removals,
    ...entries.map((entry) => entry.target),
  ]) {
    const destination = safePath(output, target);
    if (removals.has(target)) {
      const existing = NodeFS.lstatSync(destination, { throwIfNoEntry: false });
      if (existing && !existing.isFile()) {
        throw new Error(`Removal destination is not a regular file: ${target}`);
      }
    }
  }
  const retained = new Set(entries.map((entry) => entry.target));
  for (const target of new Set([...previous, ...previousRemovals])) {
    if (retained.has(target) || removals.has(target)) continue;
    const destination = safePath(output, target);
    NodeFS.rmSync(destination, { force: true });
    const original = safePath(upstream, target);
    if (NodeFS.existsSync(original)) {
      NodeFS.mkdirSync(NodePath.dirname(destination), { recursive: true });
      NodeFS.copyFileSync(original, destination);
    }
  }
  for (const entry of entries) {
    const destination = safePath(output, entry.target);
    NodeFS.mkdirSync(NodePath.dirname(destination), { recursive: true });
    copyIfChanged(entry.source, destination);
  }
  for (const target of removals) NodeFS.rmSync(safePath(output, target), { force: true });
  return entries.map((entry) => entry.target);
}

function revisionFile(repository, commit, file) {
  const entry = git(repository, "--literal-pathspecs", "ls-tree", "-z", commit, "--", file);
  if (!entry.length) return null;
  if (!/^100[0-7]{3} blob /.test(entry)) {
    throw new Error(`Revision path is not a regular file: ${file}`);
  }
  return NodeChildProcess.execFileSync("git", ["-C", repository, "show", `${commit}:${file}`], {
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 32 * 1024 * 1024,
    env: gitEnvironment(repository),
  });
}

export function planUpstreamUpdate(project, repository, composition, from, to) {
  for (const commit of [from, to]) {
    if (!/^[a-f0-9]{40}$/.test(commit ?? "")) throw new Error("Use full commit SHAs.");
    if (git(repository, "rev-parse", "--verify", `${commit}^{commit}`).trim() !== commit) {
      throw new Error("Revision must identify a commit.");
    }
  }
  const collisions = [];
  const sources = new Map(composition.overrides.map((item) => [item.target, item.source]));
  for (const item of composition.additions) {
    const source = safePath(project, item.source);
    for (const file of filesAt(project, item.source)) {
      const suffix = NodePath.relative(source, safePath(project, file));
      const target = suffix
        ? `${item.target}/${suffix.split(NodePath.sep).join("/")}`
        : item.target;
      safePath(project, target);
      sources.set(target, file);
      if (revisionFile(repository, to, target) !== null) collisions.push(target);
    }
  }
  const overrides = composition.overrides.map((item) => {
    safePath(project, item.target);
    const base = revisionFile(repository, from, item.target);
    if (!base || digest(base) !== item.upstreamSha256 || item.upstreamCommit !== from) {
      throw new Error(`Override does not match the base pin: ${item.target}`);
    }
    const ours = NodeFS.readFileSync(safePath(project, item.source));
    const theirs = revisionFile(repository, to, item.target);
    const entry = {
      source: item.source,
      target: item.target,
      upstreamCommit: to,
      upstreamSha256: theirs ? digest(theirs) : null,
    };
    if (!theirs) return { ...entry, status: "removed-upstream", proposal: null };
    if (
      [base, ours, theirs].some(
        (bytes) => bytes.includes(0) || !Buffer.from(bytes.toString("utf8")).equals(bytes),
      )
    ) {
      return { ...entry, status: "binary-review", proposal: null };
    }
    if (base.equals(theirs))
      return { ...entry, status: "unchanged-upstream", proposal: ours.toString("utf8") };
    const local = safePath(project, ".local");
    NodeFS.mkdirSync(local, { recursive: true });
    const scratch = NodeFS.mkdtempSync(NodePath.join(local, "upstream-merge-"));
    try {
      const files = [ours, base, theirs].map((content, index) => {
        const file = NodePath.join(scratch, String(index));
        NodeFS.writeFileSync(file, content);
        return file;
      });
      const merge = NodeChildProcess.spawnSync(
        "git",
        ["merge-file", "-p", "--diff3", "-L", "Paperkite", "-L", from, "-L", to, ...files],
        {
          encoding: "utf8",
          maxBuffer: 32 * 1024 * 1024,
        },
      );
      if (merge.error) throw merge.error;
      if (merge.status === null || merge.status < 0 || merge.status >= 128) {
        throw new Error(`Three-way comparison failed: ${item.target}`);
      }
      return {
        ...entry,
        status: merge.status === 0 ? "merge-proposal" : "conflict",
        proposal: merge.stdout,
      };
    } finally {
      NodeFS.rmSync(scratch, { recursive: true, force: true });
    }
  });
  const removals = (composition.removals ?? []).map((item) => {
    safePath(project, item.target);
    const base = revisionFile(repository, from, item.target);
    if (!base || digest(base) !== item.upstreamSha256 || item.upstreamCommit !== from) {
      throw new Error(`Removal does not match the base pin: ${item.target}`);
    }
    const theirs = revisionFile(repository, to, item.target);
    return {
      target: item.target,
      reason: item.reason,
      upstreamCommit: to,
      upstreamSha256: theirs ? digest(theirs) : null,
      status:
        theirs === null
          ? "removed-upstream"
          : base.equals(theirs)
            ? "unchanged-upstream"
            : "review-removal",
    };
  });
  const tracked = resolveSourceChecks(project, composition, sources, (file) =>
    revisionFile(repository, from, file),
  );
  const sourceReviews = [];
  for (const { upstream, upstreamSha256, checks } of tracked) {
    const next = revisionFile(repository, to, upstream);
    const nextHash = next === null ? null : digest(next);
    if (nextHash === upstreamSha256) continue;
    sourceReviews.push({
      upstream,
      upstreamSha256: nextHash,
      status: next === null ? "removed-upstream" : "review-source",
      checks,
    });
  }
  return { from, to, sourceReviews, collisions, overrides, removals };
}

export function assertIndexMatchesWorkingTree(project) {
  const unstaged = git(project, "diff", "--name-only", "--no-ext-diff", "-z");
  const untracked = git(project, "ls-files", "--others", "--exclude-standard", "-z");
  const unmerged = git(project, "ls-files", "--unmerged", "-z");
  if (unstaged || untracked || unmerged) {
    throw new Error(
      "Pre-commit requires owned working files to match the index. Stage the intended inputs first; no files are stashed or rewritten.",
    );
  }
  return git(project, "ls-files", "--stage", "-z");
}

export function installHooks(project, node, pnpm) {
  const hook = safePath(project, "tooling/hooks/pre-commit");
  if (!NodeFS.statSync(hook).isFile()) throw new Error("The owned pre-commit hook is missing.");
  NodeFS.accessSync(hook, NodeFS.constants.X_OK);
  let configured = "";
  try {
    configured = git(project, "config", "--get", "core.hooksPath").trim();
  } catch (error) {
    if (error.status !== 1) throw error;
  }
  if (configured && !["tooling/hooks", ".build/t3/.vite-hooks/_"].includes(configured)) {
    throw new Error(`Refusing to replace custom hooks: ${configured}`);
  }
  git(project, "config", "--local", "paperkite.node", node);
  git(project, "config", "--local", "paperkite.pnpm", pnpm);
  git(project, "config", "--local", "core.hooksPath", "tooling/hooks");
}

function configureHooks() {
  const pnpm = (process.env.PATH ?? "")
    .split(NodePath.delimiter)
    .map((directory) => NodePath.resolve(directory, "pnpm"))
    .find((file) => NodeFS.existsSync(file) && NodeFS.statSync(file).isFile());
  if (!pnpm) throw new Error("Install the pinned isolated pnpm before configuring hooks.");
  const expected = json(NodePath.join(root, "package.json")).packageManager;
  const version = NodeChildProcess.execFileSync(pnpm, ["--version"], {
    encoding: "utf8",
    env: {
      ...process.env,
      COREPACK_ENABLE_NETWORK: "0",
      pnpm_config_verify_deps_before_run: "error",
    },
  }).trim();
  if (`pnpm@${version}` !== expected) throw new Error(`Use isolated ${expected}.`);
  installHooks(root, process.execPath, pnpm);
}

function verify() {
  const pin = json(NodePath.join(root, "integration/t3/upstream.json"));
  const upstream = NodePath.join(root, "vendor/t3");
  if (git(upstream, "rev-parse", "HEAD").trim() !== pin.commit) {
    throw new Error("T3 checkout does not match integration/t3/upstream.json.");
  }
  if (git(upstream, "remote", "get-url", "origin").trim() !== pin.repository) {
    throw new Error("T3 origin does not match the approved upstream repository.");
  }
  if (git(upstream, "status", "--porcelain", "--untracked-files=all").trim()) {
    throw new Error("T3 source is modified. Put changes in owned sources or explicit overrides.");
  }
  const gitlink = git(root, "ls-files", "--stage", "--", "vendor/t3").trim().split(/\s+/);
  if (gitlink[0] !== "160000" || gitlink[1] !== pin.commit) {
    throw new Error("Stage the matching vendor/t3 gitlink together with the upstream pin.");
  }
  const product = json(NodePath.join(root, "package.json"));
  const base = json(NodePath.join(upstream, "package.json"));
  if (
    product.engines.node !== base.engines.node ||
    product.packageManager !== base.packageManager
  ) {
    throw new Error("Paperkite toolchain must match the pinned T3 toolchain.");
  }
  return { pin, upstream };
}

function verifyComposition({ pin, upstream }) {
  const composition = json(NodePath.join(root, "integration/t3/composition.json"));
  for (const item of composition.overrides) {
    if (item.upstreamCommit !== pin.commit) {
      throw new Error(`Override does not match the current pin: ${item.target}`);
    }
  }
  for (const item of composition.removals ?? []) {
    if (item.upstreamCommit !== pin.commit) {
      throw new Error(`Removal does not match the current pin: ${item.target}`);
    }
  }
  return { composition, entries: planOverlay(root, upstream, composition) };
}

function compose(allowMissingLock = false) {
  const { pin, upstream } = verify();
  const output = safePath(root, ".build/t3");
  const marker = NodePath.join(output, ".paperkite-composition.json");
  const previous = NodeFS.existsSync(marker) ? json(marker) : null;
  if (NodeFS.existsSync(output) && !previous) {
    throw new Error("Refusing to replace an unmanaged .build/t3 directory.");
  }
  const { composition, entries } = verifyComposition({ pin, upstream });
  const sources = entries.map((entry) => ({
    source: NodePath.relative(root, entry.source).split(NodePath.sep).join("/"),
    target: entry.target,
  }));
  if (!previous || previous.commit !== pin.commit) {
    NodeFS.rmSync(output, { recursive: true, force: true });
    NodeFS.mkdirSync(output, { recursive: true });
    // Copy tracked entries without following upstream reference symlinks or nested gitlinks.
    try {
      for (const entry of git(upstream, "ls-files", "--stage", "-z").split("\0").filter(Boolean)) {
        const [metadata, file] = entry.split("\t");
        const mode = metadata.split(" ")[0];
        const destination = NodePath.join(output, file);
        NodeFS.mkdirSync(NodePath.dirname(destination), { recursive: true });
        if (mode === "160000") NodeFS.mkdirSync(destination, { recursive: true });
        else if (mode === "120000")
          NodeFS.symlinkSync(NodeFS.readlinkSync(NodePath.join(upstream, file)), destination);
        else {
          NodeFS.copyFileSync(NodePath.join(upstream, file), destination);
          NodeFS.chmodSync(destination, Number.parseInt(mode, 8) & 0o777);
        }
      }
    } catch (error) {
      NodeFS.rmSync(output, { recursive: true, force: true });
      throw error;
    }
  }
  const targets = applyOverlay(
    root,
    upstream,
    output,
    composition,
    previous?.commit === pin.commit ? previous.targets : [],
    previous?.commit === pin.commit ? (previous.removals ?? []) : [],
  );
  if (composition.productLock) {
    const productLock = safePath(root, composition.productLock);
    if (NodeFS.existsSync(productLock)) {
      copyIfChanged(productLock, NodePath.join(output, "pnpm-lock.yaml"));
      sources.push({ source: composition.productLock, target: "pnpm-lock.yaml" });
    } else if (!allowMissingLock) {
      throw new Error("Product lock is missing. Run pnpm lock explicitly before installing.");
    }
  }
  NodeFS.writeFileSync(
    marker,
    `${JSON.stringify({ commit: pin.commit, targets, sources, removals: planRemovals(upstream, composition) }, null, 2)}\n`,
  );
  return output;
}

export function isolatedEnvironment(environment) {
  return Object.fromEntries(
    Object.entries(environment).filter(
      ([key]) => !key.startsWith("T3CODE_") && !key.startsWith("T3_") && !key.startsWith("VITE_"),
    ),
  );
}

function run(cwd, args, env = {}, isolated = false) {
  NodeChildProcess.execFileSync("pnpm", ["--config.verify-deps-before-run=error", ...args], {
    cwd,
    stdio: "inherit",
    env: {
      ...(isolated ? isolatedEnvironment(process.env) : process.env),
      VP_REMOTE_CACHE: "off",
      VP_REMOTE_CACHE_URL: "",
      ...env,
      // pnpm marks script children as already verified; a new pnpm invocation must check again.
      pnpm_config_verify_deps_before_run: "error",
    },
  });
}

function main(action) {
  if (action === "verify") {
    verifyComposition(verify());
    console.log("Pinned T3 checkout, toolchain and composition verified.");
    return;
  }
  if (action === "update-plan") {
    const { pin, upstream } = verify();
    const plan = planUpstreamUpdate(
      root,
      process.argv[4] ?? upstream,
      json(NodePath.join(root, "integration/t3/composition.json")),
      pin.commit,
      process.argv[3],
    );
    const local = safePath(root, ".local");
    NodeFS.mkdirSync(local, { recursive: true });
    const directory = NodeFS.mkdtempSync(NodePath.join(local, "upstream-plan-"));
    NodeFS.writeFileSync(
      NodePath.join(directory, "plan.json"),
      `${JSON.stringify(plan, null, 2)}\n`,
    );
    for (const review of plan.sourceReviews) {
      const change = review.status === "removed-upstream" ? "removed or moved" : "changed";
      console.log(`Review Paperkite behavior for ${review.upstream} (${change})`);
      for (const { source, test, scenario } of review.checks) {
        console.log(`  ${source}\n    ${scenario}\n    See ${test}`);
      }
    }
    console.log(`Update proposal only; no sources or pins changed: ${directory}`);
    if (
      plan.sourceReviews.length ||
      plan.collisions.length ||
      plan.overrides.some(
        (entry) => !["unchanged-upstream", "merge-proposal"].includes(entry.status),
      ) ||
      plan.removals.some((entry) => entry.status !== "unchanged-upstream")
    )
      process.exitCode = 1;
    return;
  }
  if (action === "hooks") {
    verify();
    const required = json(NodePath.join(root, "package.json")).engines.node;
    if (process.version !== `v${required}`) throw new Error(`Use isolated Node ${required}.`);
    configureHooks();
    console.log("Paperkite pre-commit hook configured for this checkout.");
    return;
  }
  const stagedIndex = action === "pre-commit" ? assertIndexMatchesWorkingTree(root) : null;
  const output = compose(action === "lock");
  if (action === "compose") {
    console.log(`Composed workspace: ${output}`);
    return;
  }
  const required = json(NodePath.join(root, "package.json")).engines.node;
  if (process.version !== `v${required}`) throw new Error(`Use isolated Node ${required}.`);
  if (action === "lock") {
    run(output, ["install", "--lockfile-only", "--ignore-scripts", "--prefer-offline"]);
    const composition = json(NodePath.join(root, "integration/t3/composition.json"));
    NodeFS.copyFileSync(
      NodePath.join(output, "pnpm-lock.yaml"),
      safePath(root, composition.productLock),
    );
  } else if (action === "setup") {
    configureHooks();
    try {
      run(output, [
        "install",
        "--frozen-lockfile",
        "--filter",
        "@t3tools/web...",
        "--filter",
        "t3...",
        "--filter",
        "@t3tools/scripts...",
        "--filter",
        "@t3tools/oxlint-plugin-t3code...",
      ]);
    } finally {
      // Native prepare configures hooks for its own Git root, which is this product checkout.
      configureHooks();
    }
  } else if (action === "pre-commit") {
    run(output, ["--filter", "@t3tools/scripts", "run", "paperkite:check-staged", "--root", root]);
    if (assertIndexMatchesWorkingTree(root) !== stagedIndex) {
      throw new Error("The index changed during pre-commit; run the checks again.");
    }
  } else if (action === "knip") {
    run(output, ["--filter", "@t3tools/scripts", "run", "paperkite:check-knip", "--root", root]);
  } else if (action === "i18n-check") {
    run(output, ["--filter", "@t3tools/scripts", "run", "paperkite:check-i18n"]);
  } else if (action === "pr-graph") {
    run(output, [
      "--filter",
      "@t3tools/scripts",
      "exec",
      "node",
      "paperkite/checkPrGraph.ts",
      "--root",
      output,
    ]);
  } else if (action === "check") {
    const paths = json(NodePath.join(output, ".paperkite-composition.json")).targets;
    run(output, ["exec", "vp", "fmt", "--check", ...paths]);
    run(output, ["exec", "vp", "lint", "--report-unused-disable-directives", ...paths]);
    run(output, [
      "exec",
      "vp",
      "run",
      "--filter",
      "@t3tools/web",
      "--filter",
      "t3",
      "--filter",
      "@paperkite/*",
      "--filter",
      "@t3tools/scripts",
      "typecheck",
    ]);
    run(output, [
      "--filter",
      "@t3tools/scripts",
      "exec",
      "vp",
      "test",
      "run",
      "--config",
      "../vite.config.ts",
      "--dir",
      ".",
      "paperkite/checkPrGraph.test.ts",
    ]);
    run(output, [
      "--filter",
      "@t3tools/scripts",
      "exec",
      "node",
      "paperkite/checkPrGraph.ts",
      "--root",
      output,
    ]);
  } else if (action === "build" || action === "backend-bundle") {
    if (action === "build") {
      run(output, ["exec", "vp", "run", "--filter", "@t3tools/web", "--filter", "t3", "build"]);
    }
    run(output, [
      "--filter",
      "@t3tools/scripts",
      "exec",
      "node",
      "paperkite/checkBackendBundle.ts",
      "--dist",
      NodePath.join(output, "apps/server/dist"),
    ]);
  } else if (action === "proof") {
    run(
      output,
      ["exec", "node", "apps/server/src/paperkite/prove.ts"],
      { PAPERKITE_ROOT: root },
      true,
    );
  } else if (action === "dev" || action === "start") {
    run(
      output,
      [
        "exec",
        "node",
        "apps/server/src/paperkite/main.ts",
        "--root",
        root,
        "--home",
        NodePath.join(root, ".local/t3"),
        "--static-dir",
        NodePath.join(output, "apps/web/dist"),
        ...process.argv.slice(3),
      ],
      {
        T3CODE_DEV_SEED: "0",
        T3CODE_HOME: NodePath.join(root, ".local/t3"),
        T3CODE_CLI_PATH: NodePath.join(root, "tooling/paperkite"),
        PAPERKITE_ROOT: root,
        PAPERKITE_NODE: process.execPath,
      },
      true,
    );
  } else {
    throw new Error(
      "Use verify, update-plan, compose, lock, setup, hooks, pre-commit, check, knip, i18n-check, pr-graph, backend-bundle, build, proof, start or dev.",
    );
  }
}

if (
  process.argv[1] &&
  NodePath.resolve(process.argv[1]) === NodeURL.fileURLToPath(import.meta.url)
) {
  try {
    main(process.argv[2]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
