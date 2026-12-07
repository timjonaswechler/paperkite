import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";

function fixture(t, missingDependency) {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "paperkite-pnpm-"));
  if (process.env.B03_PROCESS_LOG) {
    NodeFS.appendFileSync(
      process.env.B03_PROCESS_LOG,
      `${JSON.stringify({ event: "registered-own-package-fixture", root, beforeCreation: true })}\n`,
    );
  }
  t.after(() => NodeFS.rmSync(root, { recursive: true, force: true }));
  const project = NodePath.join(root, "project");
  const vendor = NodePath.join(project, "vendor/t3");
  NodeFS.mkdirSync(vendor, { recursive: true });
  const git = (cwd, ...args) =>
    NodeChildProcess.execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
  const write = (file, value) => {
    const target = NodePath.join(project, file);
    NodeFS.mkdirSync(NodePath.dirname(target), { recursive: true });
    NodeFS.writeFileSync(target, value);
  };
  const manifest = JSON.stringify({
    name: "@t3tools/scripts",
    private: true,
    engines: { node: process.versions.node },
    packageManager: "pnpm@12.14.0",
    scripts: { "paperkite:check-i18n": "node marker.cjs" },
    ...(missingDependency
      ? { dependencies: { "never-installed-synthetic-package": "1.0.0" } }
      : {}),
  });
  write("package.json", manifest);
  write("vendor/t3/package.json", manifest);
  write("vendor/t3/.npmrc", "verify-deps-before-run=error\noffline=true\n");
  write("vendor/t3/marker.cjs", 'console.log("OWN_NATIVE_OPERATION_REACHED");\n');
  git(vendor, "init", "--quiet");
  git(vendor, "add", ".");
  git(
    vendor,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "commit",
    "--quiet",
    "-m",
    "fixture",
  );
  git(vendor, "remote", "add", "origin", vendor);
  const pin = git(vendor, "rev-parse", "HEAD");
  git(project, "init", "--quiet");
  git(project, "update-index", "--add", "--cacheinfo", `160000,${pin},vendor/t3`);
  write("integration/t3/upstream.json", JSON.stringify({ commit: pin, repository: vendor }));
  write("integration/t3/composition.json", JSON.stringify({ additions: [], overrides: [] }));
  write("tooling/bootstrap.mjs", NodeFS.readFileSync(new URL("./bootstrap.mjs", import.meta.url)));
  if (process.env.B03_PROCESS_LOG) {
    const files = Object.fromEntries(
      [
        "package.json",
        "vendor/t3/package.json",
        "vendor/t3/.npmrc",
        "vendor/t3/marker.cjs",
        "tooling/bootstrap.mjs",
        "integration/t3/upstream.json",
        "integration/t3/composition.json",
      ].map((name) => {
        const bytes = NodeFS.readFileSync(NodePath.join(project, name));
        return [
          name,
          {
            bytes: bytes.toString(),
            sha256: NodeCrypto.createHash("sha256").update(bytes).digest("hex"),
          },
        ];
      }),
    );
    NodeFS.appendFileSync(
      process.env.B03_PROCESS_LOG,
      `${JSON.stringify({ event: "own-package-fixture", root, project, files, missingDependency, beforeNativeStart: true })}\n`,
    );
  }
  return project;
}

NodeTest.test(
  "bootstrap enforces native dependency validation without blocking consistent fixtures",
  (t) => {
    for (const policy of ["false", "warn", undefined]) {
      for (const missingDependency of [true, false]) {
        const project = fixture(t, missingDependency);
        const env = { ...process.env };
        if (policy === undefined) delete env.pnpm_config_verify_deps_before_run;
        else env.pnpm_config_verify_deps_before_run = policy;
        const result = NodeChildProcess.spawnSync(
          process.execPath,
          ["tooling/bootstrap.mjs", "i18n-check"],
          {
            cwd: project,
            encoding: "utf8",
            env,
          },
        );
        NodeAssert.equal(result.status, missingDependency ? 1 : 0, result.stderr);
        NodeAssert.equal(
          result.stdout.includes("OWN_NATIVE_OPERATION_REACHED"),
          !missingDependency,
        );
        if (missingDependency) NodeAssert.match(result.stderr, /ERR_PNPM_VERIFY_DEPS_BEFORE_RUN/);
      }
    }
  },
);
