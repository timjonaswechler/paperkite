import * as NodeAssert from "node:assert/strict";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeTest from "node:test";

import { applyOverlay, planOverlay, planRemovals } from "./bootstrap.mjs";
import "./ci-browser.test.mjs";

function fixture(t) {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "paperkite-removals-"));
  t.after(() => NodeFS.rmSync(root, { recursive: true, force: true }));
  const [project, upstream, output] = ["project", "upstream", "output"].map((name) =>
    NodePath.join(root, name),
  );
  for (const directory of [project, upstream, output]) NodeFS.mkdirSync(directory);
  const write = (base, relative, content) => {
    const target = NodePath.join(base, relative);
    NodeFS.mkdirSync(NodePath.dirname(target), { recursive: true });
    NodeFS.writeFileSync(target, content);
  };
  const content = "native peer implementation\n";
  const removal = {
    target: "src/peer.ts",
    reason: "Removed Product feature; the pinned Native source remains unchanged.",
    upstreamCommit: "a".repeat(40),
    upstreamSha256: NodeCrypto.createHash("sha256").update(content).digest("hex"),
  };
  write(upstream, removal.target, content);
  write(output, removal.target, content);
  write(output, "previous.ts", "must survive rejected composition");
  return { root, project, upstream, output, write, content, removal };
}

NodeTest.test("reviewed removal affects only composition and is restored when withdrawn", (t) => {
  const { project, upstream, output, write, content, removal } = fixture(t);
  write(project, "product.ts", "supported product source");
  const composition = {
    additions: [{ source: "product.ts", target: "product.ts" }],
    overrides: [],
    removals: [removal],
  };
  NodeAssert.deepEqual(planRemovals(upstream, composition), [removal.target]);
  const previous = applyOverlay(project, upstream, output, composition);
  NodeAssert.deepEqual(previous, ["product.ts"]);
  NodeAssert.equal(NodeFS.existsSync(NodePath.join(output, removal.target)), false);
  NodeAssert.equal(NodeFS.readFileSync(NodePath.join(upstream, removal.target), "utf8"), content);
  NodeAssert.equal(
    NodeFS.readFileSync(NodePath.join(output, "product.ts"), "utf8"),
    "supported product source",
  );

  NodeFS.utimesSync(NodePath.join(output, "product.ts"), 946684800, 946684800);
  applyOverlay(project, upstream, output, composition, previous, [removal.target]);
  NodeAssert.equal(NodeFS.existsSync(NodePath.join(output, removal.target)), false);
  NodeAssert.equal(NodeFS.statSync(NodePath.join(output, "product.ts")).mtimeMs, 946684800000);

  applyOverlay(project, upstream, output, { ...composition, removals: [] }, previous, [
    removal.target,
  ]);
  NodeAssert.equal(NodeFS.readFileSync(NodePath.join(output, removal.target), "utf8"), content);
  NodeAssert.equal(NodeFS.readFileSync(NodePath.join(upstream, removal.target), "utf8"), content);

  applyOverlay(project, upstream, output, composition, previous);
  write(project, "replacement.ts", "reviewed integration");
  applyOverlay(
    project,
    upstream,
    output,
    {
      additions: [],
      overrides: [{ ...removal, source: "replacement.ts" }],
    },
    previous,
    [removal.target],
  );
  NodeAssert.equal(
    NodeFS.readFileSync(NodePath.join(output, removal.target), "utf8"),
    "reviewed integration",
  );
  NodeAssert.equal(NodeFS.readFileSync(NodePath.join(upstream, removal.target), "utf8"), content);
});

NodeTest.test("invalid removal provenance and overlay collisions fail before mutation", (t) => {
  const { project, upstream, output, write, content, removal } = fixture(t);
  write(project, "replacement.ts", "replacement");
  const invalid = [
    { ...removal, reason: "" },
    { ...removal, upstreamCommit: "main" },
    { ...removal, upstreamSha256: "0".repeat(64) },
    { ...removal, target: "missing.ts" },
    { ...removal, target: "src" },
    { ...removal, target: "../outside.ts" },
  ];
  for (const candidate of invalid) {
    NodeAssert.throws(() =>
      applyOverlay(
        project,
        upstream,
        output,
        {
          additions: [],
          overrides: [],
          removals: [candidate],
        },
        ["previous.ts"],
      ),
    );
    NodeAssert.equal(
      NodeFS.readFileSync(NodePath.join(output, "previous.ts"), "utf8"),
      "must survive rejected composition",
    );
    NodeAssert.equal(NodeFS.readFileSync(NodePath.join(output, removal.target), "utf8"), content);
  }
  NodeAssert.throws(
    () =>
      planOverlay(project, upstream, {
        additions: [],
        overrides: [],
        removals: [removal, removal],
      }),
    /Duplicate removal/,
  );
  NodeAssert.throws(
    () =>
      applyOverlay(
        project,
        upstream,
        output,
        {
          additions: [],
          overrides: [{ ...removal, source: "replacement.ts" }],
          removals: [removal],
        },
        ["previous.ts"],
      ),
    /Removal overlaps/,
  );
  NodeAssert.equal(
    NodeFS.readFileSync(NodePath.join(output, "previous.ts"), "utf8"),
    "must survive rejected composition",
  );
  write(upstream, removal.target, "changed upstream");
  NodeAssert.throws(
    () => planRemovals(upstream, { removals: [removal] }),
    /Upstream removal drift/,
  );
  NodeAssert.equal(NodeFS.readFileSync(NodePath.join(output, removal.target), "utf8"), content);
});

NodeTest.test(
  "removal cannot traverse source or destination symlinks or remove directories",
  (t) => {
    const { root, project, upstream, output, write, removal } = fixture(t);
    write(root, "outside/keep.ts", "untouched");
    NodeFS.symlinkSync(NodePath.join(root, "outside"), NodePath.join(output, "linked"), "dir");
    write(upstream, "linked/keep.ts", "native");
    const linked = {
      ...removal,
      target: "linked/keep.ts",
      upstreamSha256: NodeCrypto.createHash("sha256").update("native").digest("hex"),
    };
    NodeAssert.throws(
      () =>
        applyOverlay(
          project,
          upstream,
          output,
          {
            additions: [],
            overrides: [],
            removals: [linked],
          },
          ["previous.ts"],
        ),
      /symlinks/,
    );
    NodeAssert.equal(
      NodeFS.readFileSync(NodePath.join(output, "previous.ts"), "utf8"),
      "must survive rejected composition",
    );
    NodeAssert.equal(
      NodeFS.readFileSync(NodePath.join(root, "outside/keep.ts"), "utf8"),
      "untouched",
    );

    NodeFS.rmSync(NodePath.join(output, removal.target));
    NodeFS.mkdirSync(NodePath.join(output, removal.target));
    write(output, `${removal.target}/keep.ts`, "not a removable file");
    NodeAssert.throws(
      () =>
        applyOverlay(
          project,
          upstream,
          output,
          {
            additions: [],
            overrides: [],
            removals: [removal],
          },
          ["previous.ts"],
        ),
      /not a regular file/,
    );
    NodeAssert.equal(
      NodeFS.readFileSync(NodePath.join(output, removal.target, "keep.ts"), "utf8"),
      "not a removable file",
    );

    NodeFS.symlinkSync(NodePath.join(root, "outside"), NodePath.join(upstream, "escape"), "dir");
    NodeAssert.throws(
      () =>
        planRemovals(upstream, {
          removals: [{ ...removal, target: "escape/keep.ts" }],
        }),
      /symlinks/,
    );
  },
);
