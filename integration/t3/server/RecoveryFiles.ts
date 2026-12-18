// @effect-diagnostics nodeBuiltinImport:off -- Effect's digest API requires the entire file in memory.
import * as NodeCrypto from "node:crypto";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { scratchFolderRoot } from "../../project/ManagedProjectFolders.ts";
import { restoreRequest } from "./Isolation.ts";
import * as ProductStorage from "./ProductStorage.ts";

class RecoveryError extends Schema.TaggedError<RecoveryError, { readonly brand: unique symbol }>()(
  "PaperkiteRecoveryError",
  {
    reason: Schema.String,
  },
) {
  override get message(): string {
    return "Paperkite preflight failed. " + this.reason;
  }
}

export const refuse = (reason: string) => new RecoveryError({ reason });

// Every parent must already have been checked. In particular a dangling link is not absent.
export const inspect = Effect.fn("Recovery.inspect")(function* (
  entry: string,
  expected?: "Directory" | "File",
) {
  const fs = yield* FileSystem.FileSystem;
  const info = yield* fs.lstat(entry).pipe(
    Effect.catchIf(
      (error) => error.reason._tag === "NotFound",
      () => Effect.undefined,
    ),
  );
  if (info === undefined) return;
  if (info.type !== "Directory" && (info.type !== "File" || !Option.contains(info.nlink, 1n))) {
    return yield* refuse("Links and special files cannot be restored.");
  }
  if (expected !== undefined && info.type !== expected) {
    return yield* refuse("A recovery entry has the wrong type.");
  }
  return info;
});

export const layout = Effect.fn("Recovery.layout")(function* (home: string) {
  const path = yield* Path.Path;
  const base = yield* ProductStorage.baseDirectory(home);
  const paths = yield* ProductStorage.derivePaths(home, undefined);
  const { stateDir, dbPath } = paths;
  const workspaces = path.join(home, "workspaces");
  const scratch = scratchFolderRoot(base, path);
  const projects = path.join(base, "projects");
  const pending = path.join(home, restoreRequest);
  const receipt = path.join(home, "paperkite-restore.verified.json");
  // Select only the recovery set, never the running server's entire home.
  const entries = [
    { file: dbPath, type: "File" },
    { file: paths.settingsPath, type: "File" },
    { file: paths.keybindingsConfigPath, type: "File" },
    { file: path.join(stateDir, "keybindings-migrations"), type: "File" },
    { file: paths.attachmentsDir, type: "Directory" },
    { file: paths.environmentThemesDir, type: "Directory" },
    { file: paths.browserArtifactsDir, type: "Directory" },
    { file: paths.workflowsDir, type: "Directory" },
    { file: workspaces, type: "Directory" },
    { file: scratch, type: "Directory" },
    { file: projects, type: "Directory" },
  ] as const;
  return { home, base, paths, workspaces, scratch, projects, pending, receipt, entries };
});

export type Layout = Effect.Success<ReturnType<typeof layout>>;

export const checkTarget = Effect.fn("Recovery.checkTarget")(function* (target: Layout) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const allowed = new Set([
    target.base,
    target.paths.stateDir,
    target.pending,
    ...target.entries.map((entry) => entry.file),
  ]);
  for (const dir of [target.home, target.base, target.paths.stateDir]) {
    for (const name of yield* fs.readDirectory(dir)) {
      if (!allowed.has(path.join(dir, name))) {
        return yield* refuse("Unexpected entry in the restore target. Use an empty target.");
      }
    }
  }
});

const record = Schema.encodeEffect(
  Schema.fromJsonString(Schema.Array(Schema.NullOr(Schema.String))),
);
const encode = Schema.encodeEffect(
  Schema.fromJsonString(
    Schema.Struct({
      version: Schema.Literal(1),
      home: Schema.String,
      sha256: Schema.String,
    }),
  ),
);

// Size is independent of the number of files. Relative names, empty directories, and the
// distinction between missing and empty entries are part of the digest. The input is never
// parsed as paths or SQL. Only upload mtimes have product semantics (unsent attachment expiry).
export const inventory = Effect.fn("Recovery.inventory")(function* (target: Layout) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const digest = NodeCrypto.createHash("sha256");
  for (const entry of target.entries) {
    const stack = [entry.file];
    while (stack.length > 0) {
      const file = stack.pop();
      if (file === undefined) break;
      const info = yield* inspect(file, file === entry.file ? entry.type : undefined);
      const name = path.relative(target.home, file);
      if (info === undefined && file !== entry.file) {
        return yield* refuse("A file disappeared while reading the recovery set.");
      }
      if (info?.type === "File") {
        const hash = yield* fs.stream(file).pipe(
          Stream.runFold(
            () => NodeCrypto.createHash("sha256"),
            (sha, chunk) => sha.update(chunk),
          ),
          Effect.map((sha) => sha.digest("hex")),
        );
        const time =
          entry.file === target.paths.attachmentsDir ? Option.getOrNull(info.mtime) : null;
        digest.update(yield* record([name, "File", time?.toISOString() ?? null, hash]));
      } else {
        digest.update(yield* record([name, info?.type ?? "Missing"]));
        if (info !== undefined) {
          const children = yield* fs.readDirectory(file);
          for (const child of children.sort()) stack.push(path.join(file, child));
        }
      }
    }
  }
  const contents = yield* encode({
    version: 1,
    home: NodeCrypto.createHash("sha256").update(target.home).digest("hex"),
    sha256: digest.digest("hex"),
  });
  return contents + "\n";
});
