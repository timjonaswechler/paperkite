import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

export class InvalidRuntimeLocation extends Schema.TaggedError<InvalidRuntimeLocation>()(
  "PaperkiteInvalidRuntimeLocation",
  { reason: Schema.String },
) {
  override get message(): string {
    return `Paperkite runtime location refused: ${this.reason}.`;
  }
}

const decodeRootManifest = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ name: Schema.Literal("paperkite") })),
);

export const restoreRequest = "paperkite-restore.json";

// The native project CLI can also open a stopped database. Only a server start may
// consume the request, even if a CLI invocation happens while files are being staged.
export const checkCliHome = Effect.fn("Paperkite.checkCliHome")(function* (home: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const marker = yield* fs.lstat(path.join(home, restoreRequest)).pipe(
    Effect.catchIf(
      (error) => error.reason._tag === "NotFound",
      () => Effect.undefined,
    ),
  );
  if (marker)
    return yield* new InvalidRuntimeLocation({
      reason: "a restore is pending verification by the server",
    });
});

export const resolve = Effect.fn("Paperkite.resolveIsolation")(function* (
  root: string,
  home: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const realRoot = yield* fs.realPath(root);
  const target = path.resolve(home);
  const local = path.join(realRoot, ".local");
  if (!target.startsWith(local + path.sep)) {
    return yield* new InvalidRuntimeLocation({
      reason: "home must be below this checkout's .local directory",
    });
  }
  const manifest = yield* fs.readFileString(path.join(realRoot, "package.json"));
  yield* decodeRootManifest(manifest);
  let current = target;
  while (!(yield* fs.exists(current))) current = path.dirname(current);
  const existing = yield* fs.realPath(current);
  if (existing !== current) {
    return yield* new InvalidRuntimeLocation({
      reason: "home cannot traverse symlinked directories",
    });
  }
  return { root: realRoot, home: target, workspace: path.join(target, "workspaces") };
});
