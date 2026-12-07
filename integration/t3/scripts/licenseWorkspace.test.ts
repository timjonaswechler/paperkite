// @effect-diagnostics nodeBuiltinImport:off -- Tests exercise the actual filesystem build-plugin boundary.

import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";

import { describe, expect, it, vi } from "vite-plus/test";

import { generateThirdPartyLicenseManifest } from "../lib/third-party-licenses.ts";

async function json(path: string, value: unknown): Promise<void> {
  await NodeFSP.mkdir(NodePath.dirname(path), { recursive: true });
  await NodeFSP.writeFile(path, JSON.stringify(value));
}

async function fixture() {
  const superroot = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "license-workspace-"));
  const root = NodePath.join(superroot, "workspace");
  const app = NodePath.join(root, "apps/app/package.json");
  await json(app, { name: "app", dependencies: { direct: "1" } });
  await NodeFSP.writeFile(
    NodePath.join(root, "pnpm-workspace.yaml"),
    "packages: []\noverrides: {}\n",
  );
  const pkg = async (relative: string, name: string, extra: Record<string, unknown> = {}) => {
    const directory = NodePath.join(root, relative);
    await json(NodePath.join(directory, "package.json"), {
      name,
      version: "1.0.0",
      license: "MIT",
      exports: {},
      ...extra,
    });
    await NodeFSP.writeFile(NodePath.join(directory, "LICENSE"), `${name} license terms\n`);
    return directory;
  };
  const direct = await pkg("node_modules/.pnpm/direct@1/node_modules/direct", "direct", {
    dependencies: { nested: "1", ancestor: "1" },
  });
  await NodeFSP.symlink(direct, NodePath.join(root, "node_modules/direct"), "dir");
  await pkg("node_modules/.pnpm/direct@1/node_modules/direct/node_modules/nested", "nested", {
    license: "BSD-2-Clause",
  });
  await pkg("node_modules/ancestor", "ancestor", { license: "Apache-2.0" });
  return {
    superroot,
    root,
    app,
    direct,
    pkg,
    collect: () =>
      generateThirdPartyLicenseManifest({
        workspaceRoot: root,
        packageManifests: [{ bundle: "web", path: app }],
      }),
    async [Symbol.asyncDispose]() {
      await NodeFSP.rm(superroot, { recursive: true, force: true });
    },
  };
}

describe("workspace-bound native license collection", () => {
  it("keeps direct, transitive, nested, ancestor and pnpm-linked package notices", async () => {
    await using f = await fixture();
    expect((await f.collect()).entries).toEqual([
      {
        bundles: ["web"],
        kind: "package",
        name: "ancestor",
        version: "1.0.0",
        license: "Apache-2.0",
        noticeText: "ancestor license terms",
        sourceUrl: null,
      },
      {
        bundles: ["web"],
        kind: "package",
        name: "direct",
        version: "1.0.0",
        license: "MIT",
        noticeText: "direct license terms",
        sourceUrl: null,
      },
      {
        bundles: ["web"],
        kind: "package",
        name: "nested",
        version: "1.0.0",
        license: "BSD-2-Clause",
        noticeText: "nested license terms",
        sourceUrl: null,
      },
    ]);
  });

  it("honors actual pinned pnpm removal and alias edges, not a package filter", async () => {
    await using f = await fixture();
    await json(f.app, { name: "app", dependencies: { direct: "1", removed: "1", alias: "^1" } });
    await f.pkg("node_modules/removed", "removed", { license: "UNLICENSED" });
    await f.pkg("node_modules/alias", "actual-alias");
    await NodeFSP.writeFile(
      NodePath.join(f.root, "pnpm-workspace.yaml"),
      'overrides:\n  "app>removed": "-"\n  "app>alias": "npm:actual-alias@1"\n',
    );
    const entries = (await f.collect()).entries;
    expect(entries.map((entry) => entry.name)).toEqual([
      "actual-alias",
      "ancestor",
      "direct",
      "nested",
    ]);
    expect(entries[0]).toMatchObject({ license: "MIT", noticeText: "actual-alias license terms" });
  });

  it("still validates a removed install edge when its actual bytes are bundled", async () => {
    await using f = await fixture();
    const removed = await f.pkg("node_modules/removed", "removed", { license: "UNLICENSED" });
    const module = NodePath.join(removed, "index.js");
    await NodeFSP.writeFile(module, "export {};\n");
    await json(f.app, { name: "app", dependencies: { removed: "1" } });
    await NodeFSP.writeFile(
      NodePath.join(f.root, "pnpm-workspace.yaml"),
      'overrides:\n  "app>removed": "-"\n',
    );
    await expect(
      generateThirdPartyLicenseManifest({
        workspaceRoot: f.root,
        packageManifests: [{ bundle: "web", path: f.app }],
        bundleName: "web",
        bundledModuleIds: [module],
      }),
    ).rejects.toThrow("removed@1.0.0 does not declare a distributable license");
  });

  it("fails a missing required install edge instead of returning an incomplete manifest", async () => {
    await using f = await fixture();
    await json(f.app, { name: "app", dependencies: { required: "1" } });
    await expect(f.collect()).rejects.toThrow(
      "Required third-party license dependency required is missing",
    );
  });

  it("retains native absent optional and peer-only semantics without downgrading required edges", async () => {
    await using f = await fixture();
    await json(f.app, {
      name: "app",
      dependencies: { direct: "1" },
      optionalDependencies: { absent: "1" },
      peerDependencies: { peer: "1", optionalPeer: "1" },
      peerDependenciesMeta: { optionalPeer: { optional: true } },
    });
    expect((await f.collect()).entries.map((entry) => entry.name)).toEqual([
      "ancestor",
      "direct",
      "nested",
    ]);
  });

  it.each(["missing-notice", "invalid-license"])("fails closed on %s", async (kind) => {
    await using f = await fixture();
    if (kind === "missing-notice") await NodeFSP.rm(NodePath.join(f.direct, "LICENSE"));
    else
      await json(NodePath.join(f.direct, "package.json"), {
        name: "direct",
        version: "1.0.0",
        license: "UNLICENSED",
      });
    await expect(f.collect()).rejects.toThrow(
      kind === "missing-notice"
        ? "does not include a license or notice file"
        : "does not declare a distributable license",
    );
  });

  it.each(["ancestor", "symlink", "bundled"])(
    "rejects synthetic outside %s before package payload read",
    async (kind) => {
      await using f = await fixture();
      const outside = NodePath.join(f.superroot, "node_modules/escape");
      await json(NodePath.join(outside, "package.json"), {
        name: "escape",
        version: "9.0.0",
        license: "MIT",
        exports: {},
      });
      await NodeFSP.writeFile(NodePath.join(outside, "LICENSE"), "FORBIDDEN OUTSIDE LICENSE");
      await json(f.app, { name: "app", dependencies: kind === "bundled" ? {} : { escape: "9" } });
      const module = NodePath.join(outside, "index.js");
      await NodeFSP.writeFile(module, "export {};\n");
      if (kind === "symlink")
        await NodeFSP.symlink(outside, NodePath.join(f.root, "node_modules/escape"), "dir");
      const reads: string[] = [];
      const readFile = NodeFS.promises.readFile;
      using observer = vi.spyOn(NodeFS.promises, "readFile").mockImplementation((...args) => {
        reads.push(String(args[0]));
        return Reflect.apply(readFile, NodeFS.promises, args);
      });
      NodeModule.syncBuiltinESMExports();
      try {
        const [result] = await Promise.allSettled([
          kind === "bundled"
            ? generateThirdPartyLicenseManifest({
                workspaceRoot: f.root,
                packageManifests: [{ bundle: "web", path: f.app }],
                bundleName: "web",
                bundledModuleIds: [module],
              })
            : f.collect(),
        ]);
        expect(reads).toContain(f.app);
        expect(
          reads
            .filter((file) => file.startsWith(`${outside}${NodePath.sep}`))
            .map((file) => NodePath.relative(outside, file)),
        ).toEqual([]);
        expect(result?.status).toBe("rejected");
        if (result?.status === "rejected") {
          expect(String(result.reason)).toContain(
            kind !== "ancestor"
              ? "outside workspace"
              : "Required third-party license dependency escape is missing",
          );
        }
      } finally {
        observer.mockRestore();
        NodeModule.syncBuiltinESMExports();
      }
    },
  );
});
