import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { parseIgnoreFile, type IgnoreFile } from "../../workspace/IgnorePatterns.ts";

export class WorkspaceFilePolicyReadError extends Schema.TaggedError<
  WorkspaceFilePolicyReadError,
  { readonly brand: unique symbol }
>()("WorkspaceFilePolicyReadError", {
  path: Schema.String,
  category: Schema.Literals(["io", "invalid", "limit"]),
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    return `Workspace .ignore rules could not be read (${this.category}).`;
  }
}

interface Entry {
  readonly path: string;
  readonly kind: "file" | "directory";
  readonly symlink?: boolean;
}

interface Directory {
  readonly rules: ReadonlyArray<{ readonly directory: string; readonly file: IgnoreFile }>;
  readonly excluded: boolean;
}

const MAX_RULE_BYTES = 1_048_576;
const MAX_DEPTH = 256;
const MAX_DIRECTORIES = 65_536;

export const make = Effect.fn("WorkspaceFilePolicy.make")(function* (cwd: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.resolve(cwd);
  const states = new Map<string, Directory>();

  const readRules = Effect.fnUntraced(function* (directory: string) {
    const file = path.join(directory, ".ignore");
    const ioError = (cause: unknown) =>
      new WorkspaceFilePolicyReadError({ path: file, category: "io", cause });
    const stat = yield* fs.lstat(file).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.undefined,
      ),
      Effect.mapError(ioError),
    );
    if (stat === undefined || stat.type === "SymbolicLink") return undefined;
    if (stat.type !== "File") {
      return yield* new WorkspaceFilePolicyReadError({ path: file, category: "invalid" });
    }
    const text = yield* Effect.scoped(
      Effect.gen(function* () {
        const handle = yield* fs.open(file).pipe(Effect.mapError(ioError));
        const streamDecoder = new TextDecoder("utf-8", { fatal: true });
        let text = "";
        let size = 0;
        while (true) {
          const chunk = yield* handle
            .readAlloc(Math.min(65_536, MAX_RULE_BYTES + 1 - size))
            .pipe(Effect.map(Option.getOrUndefined), Effect.mapError(ioError));
          if (chunk === undefined) break;
          size += chunk.length;
          if (size > MAX_RULE_BYTES) {
            return yield* new WorkspaceFilePolicyReadError({ path: file, category: "limit" });
          }
          text += yield* Effect.try({
            try: () => streamDecoder.decode(chunk, { stream: true }),
            catch: (cause) =>
              new WorkspaceFilePolicyReadError({ path: file, category: "invalid", cause }),
          });
        }
        return (
          text +
          (yield* Effect.try({
            try: () => streamDecoder.decode(),
            catch: (cause) =>
              new WorkspaceFilePolicyReadError({ path: file, category: "invalid", cause }),
          }))
        );
      }),
    );
    const lines = text.split("\n");
    if (lines.length > 8192 || lines.some((line) => line.length > 16_384)) {
      return yield* new WorkspaceFilePolicyReadError({ path: file, category: "limit" });
    }
    return { directory, file: parseIgnoreFile(text) };
  });

  const isExcluded = (rules: Directory["rules"], absolute: string, directory: boolean) => {
    for (let index = rules.length - 1; index >= 0; index--) {
      const rule = rules[index]!;
      const relative = path.relative(rule.directory, absolute).split(path.sep).join("/");
      const decision = rule.file.decide(relative, directory);
      if (decision !== undefined) return decision === "ignored";
    }
    return false;
  };

  // Both walkers supply canonical directories or list a symlink without descending into it.
  const directoryState = Effect.fnUntraced(function* (
    directory: string,
    depth: number,
  ): Effect.fn.Return<Directory, WorkspaceFilePolicyReadError> {
    const cached = states.get(directory);
    if (cached !== undefined) return cached;
    if (depth > MAX_DEPTH || states.size >= MAX_DIRECTORIES) {
      return yield* new WorkspaceFilePolicyReadError({ path: directory, category: "limit" });
    }
    const parent =
      directory === root ? undefined : yield* directoryState(path.dirname(directory), depth + 1);
    const rules = parent?.rules ?? [];
    const excluded = parent?.excluded === true || isExcluded(rules, directory, true);
    const own = excluded ? undefined : yield* readRules(directory);
    const state = { excluded, rules: own === undefined ? rules : [...rules, own] };
    states.set(directory, state);
    return state;
  });

  const ignored = Effect.fn("WorkspaceFilePolicy.ignored")(function* (
    entries: ReadonlyArray<Entry>,
  ) {
    const result = new Set<string>();
    for (const entry of entries) {
      const segments = entry.path.split("/");
      if (
        entry.path.length > 16_384 ||
        segments.length > MAX_DEPTH ||
        entry.path.includes("\0") ||
        path.isAbsolute(entry.path) ||
        segments.some((segment) => segment === "" || segment === "." || segment === "..")
      ) {
        return yield* new WorkspaceFilePolicyReadError({ path: root, category: "invalid" });
      }
      // Do not expose repository internals if an existing checkout is opened as a folder.
      if (segments.some((segment) => segment.toLowerCase() === ".git")) {
        result.add(entry.path);
        continue;
      }
      const absolute = path.join(root, entry.path);
      const state = yield* directoryState(path.dirname(absolute), 0);
      if (
        state.excluded ||
        isExcluded(state.rules, absolute, entry.kind === "directory" && !entry.symlink)
      ) {
        result.add(entry.path);
      }
    }
    return result as ReadonlySet<string>;
  });
  return { ignored };
});
