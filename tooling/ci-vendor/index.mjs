// Preinstall action: dependencies do not exist yet (docs/internals/17_scripts.md).
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const workspace = NodeFS.realpathSync(process.env.GITHUB_WORKSPACE);
const vendor = "vendor/t3";
const environment = {
  PATH: process.env.PATH,
  HOME: process.env.RUNNER_TEMP,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "Never",
  GIT_LFS_SKIP_SMUDGE: "1",
};
function git(...args) {
  return NodeChildProcess.execFileSync("git", args, {
    cwd: workspace,
    env: environment,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

try {
  if (process.env.STATE_isPost === "true") {
    // checkout recursively removes auth in both main and post, regardless of its submodules input.
    // Our post runs first (LIFO); leave no populated vendor for checkout's recursive post walk.
    if (process.env.STATE_vendorCheckout === "true")
      git("submodule", "deinit", "--force", "--", vendor);
  } else {
    NodeFS.appendFileSync(process.env.GITHUB_STATE, "isPost=true\n");
    const pin = JSON.parse(
      NodeFS.readFileSync(NodePath.join(workspace, "integration/t3/upstream.json"), "utf8"),
    );
    requireValue(
      pin.repository === "https://github.com/pingdotgg/t3code.git" &&
        /^[0-9a-f]{40}$/.test(pin.commit),
      "Invalid public T3 pin.",
    );
    requireValue(
      git("ls-files", "--stage", "--", vendor) === `160000 ${pin.commit} 0\t${vendor}`,
      "T3 gitlink does not match the pin.",
    );
    requireValue(
      git("config", "--file", ".gitmodules", "--get", "submodule.vendor/t3.path") === vendor &&
        git("config", "--file", ".gitmodules", "--get", "submodule.vendor/t3.url") ===
          pin.repository,
      "T3 submodule metadata does not match the public pin.",
    );
    const destination = NodePath.join(workspace, vendor);
    requireValue(
      !NodeFS.existsSync(destination) ||
        (!NodeFS.lstatSync(destination).isSymbolicLink() &&
          NodeFS.statSync(destination).isDirectory() &&
          NodeFS.readdirSync(destination).length === 0),
      "CI vendor checkout requires an empty destination.",
    );
    // Read includes too: root checkout must have removed its credentials before public fetching.
    const authKeys = /^(http\.|credential\.|include|url\.|core\.sshcommand)/i;
    requireValue(
      !git("config", "--includes", "--name-only", "--list")
        .split("\n")
        .some((key) => authKeys.test(key)),
      "Refusing inherited Git authentication or URL rewriting.",
    );
    const modules = git("rev-parse", "--git-path", "modules/vendor/t3");
    requireValue(
      !NodeFS.existsSync(NodePath.resolve(workspace, modules)),
      "CI vendor checkout requires fresh module metadata.",
    );
    NodeFS.appendFileSync(process.env.GITHUB_STATE, "vendorCheckout=true\n");
    git(
      "-c",
      `submodule.${vendor}.url=${pin.repository}`,
      "-c",
      "credential.helper=",
      "-c",
      "protocol.allow=never",
      "-c",
      "protocol.https.allow=always",
      "-c",
      "submodule.recurse=false",
      "submodule",
      "update",
      "--init",
      "--depth=1",
      "--",
      vendor,
    );
    requireValue(
      git("-C", vendor, "rev-parse", "HEAD") === pin.commit &&
        git("-C", vendor, "remote", "get-url", "origin") === pin.repository &&
        git("-C", vendor, "status", "--porcelain", "--untracked-files=all") === "",
      "Fetched T3 checkout is not the clean approved pin and origin.",
    );
    requireValue(
      !git("-C", vendor, "config", "--includes", "--name-only", "--list")
        .split("\n")
        .some((key) => authKeys.test(key)),
      "Refusing Git authentication or URL rewriting in the public vendor.",
    );
  }
} catch (error) {
  console.error(
    error instanceof Error ? error.message.split("\n")[0] : "CI vendor checkout failed.",
  );
  process.exitCode = 1;
}
