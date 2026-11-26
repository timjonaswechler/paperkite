import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import * as WorkspaceFilePolicy from "./WorkspaceFilePolicy.ts";

const fixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "paperkite-folder-policy-" });
  const write = Effect.fn("FolderPolicyTest.write")(function* (file: string, contents: string) {
    const absolute = path.join(root, file);
    yield* fs.makeDirectory(path.dirname(absolute), { recursive: true });
    yield* fs.writeFileString(absolute, contents);
  });
  return { fs, path, root, write };
});

it.effect("applies folder-local rules without looking for Git metadata or parent rules", () =>
  Effect.gen(function* () {
    const { fs, path, root, write } = yield* fixture;
    yield* write(".ignore", "*.txt\n");
    yield* write(".git/config", "not a valid configuration\n");
    yield* write("project/.gitignore", "visible.txt\n");
    yield* write("project/.git/index", "not an index\n");
    yield* write("project/.ignore", "*.tmp\noutput/\n");
    yield* write("project/sub/.ignore", "!keep.tmp\n");
    yield* write("project/output/.ignore", "!result.tmp\n");
    const accessed: string[] = [];
    const policy = yield* WorkspaceFilePolicy.make(path.join(root, "project")).pipe(
      Effect.provideService(FileSystem.FileSystem, {
        ...fs,
        lstat: (file) => {
          accessed.push(path.relative(root, file).split(path.sep).join("/"));
          return fs.lstat(file);
        },
      }),
    );
    const ignored = yield* policy.ignored(
      [
        "visible.txt",
        "loose.tmp",
        "sub/keep.tmp",
        "sub/hide.tmp",
        "output/result.tmp",
        ".git/index",
      ].map((file) => ({ path: file, kind: "file" as const })),
    );
    expect([...ignored].toSorted()).toEqual([
      ".git/index",
      "loose.tmp",
      "output/result.tmp",
      "sub/hide.tmp",
    ]);
    expect(accessed.toSorted()).toEqual(["project/.ignore", "project/sub/.ignore"]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("fails closed on an invalid folder rule file", () =>
  Effect.gen(function* () {
    const { fs, path, root } = yield* fixture;
    yield* fs.writeFile(path.join(root, ".ignore"), new Uint8Array([0xc3]));
    const policy = yield* WorkspaceFilePolicy.make(root);
    const error = yield* policy.ignored([{ path: "private.txt", kind: "file" }]).pipe(Effect.flip);
    expect(error).toMatchObject({ _tag: "WorkspaceFilePolicyReadError", category: "invalid" });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
