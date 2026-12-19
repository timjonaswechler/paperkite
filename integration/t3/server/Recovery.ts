import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { isServerOwnershipHeld } from "../../serverOwnership.ts";
import { isWithinRoot } from "../../workspace/KnownWorkspaces.ts";
import { checkBindings } from "./RecoveryBindings.ts";
import { checkTarget, inspect, inventory, layout, refuse } from "./RecoveryFiles.ts";

const verify = Effect.fn("Recovery.verify")(function* (home: string, output?: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const target = yield* layout(home);
  const { base, pending, receipt, paths } = target;
  yield* inspect(home, "Directory");
  const marker = yield* inspect(pending, "File");
  const strict = marker !== undefined || output !== undefined;
  if (output !== undefined) {
    if (marker) return yield* refuse("A pending restore cannot be used as a backup source.");
    if (
      path.resolve(output) !== output ||
      isWithinRoot(path, output, home) ||
      (yield* fs.realPath(path.dirname(output))) !== path.dirname(output)
    ) {
      return yield* refuse(
        "Write the inventory to a separate absolute path outside the data home.",
      );
    }
  }

  yield* inspect(base, "Directory");
  yield* inspect(paths.stateDir, "Directory");
  const db = yield* inspect(paths.dbPath, "File");
  let hasJournal = false;
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    if (yield* inspect(paths.dbPath + suffix, "File")) hasJournal = true;
  }
  if (!db) {
    if (strict || hasJournal || (yield* inspect(receipt))) {
      return yield* refuse("The recovery database is missing.");
    }
    for (const dir of [target.workspaces, target.scratch, target.projects, paths.attachmentsDir]) {
      if ((yield* inspect(dir, "Directory")) && (yield* fs.readDirectory(dir)).length > 0) {
        return yield* refuse("Found managed data without its database.");
      }
    }
    return;
  }
  if (strict) {
    if (hasJournal)
      return yield* refuse("Database sidecars found. Stop writers and use a clean snapshot.");
    if (marker) yield* checkTarget(target);
    if (
      (yield* inspect(path.join(paths.stateDir, "server-owner.sqlite"), "File")) &&
      isServerOwnershipHeld(paths.serverRuntimeStatePath)
    ) {
      return yield* refuse("Stop the server before creating a recovery inventory.");
    }
  }
  yield* checkBindings(target, strict, hasJournal);
  if (!strict) return;
  const expected = yield* inventory(target);
  if (output !== undefined) {
    yield* fs.writeFileString(output, expected, { flag: "wx", mode: 0o600 });
    return;
  }
  if (
    !marker ||
    Number(marker.size) !== expected.length ||
    (yield* fs.readFileString(pending)) !== expected
  ) {
    return yield* refuse(
      "Recovery inventory mismatch. Verify the absolute data home and backup contents.",
    );
  }
  // Consume the request only after every check succeeded. Later user edits are legitimate.
  yield* fs.rename(pending, receipt);
});

export const preflight = Effect.fn("Recovery.preflight")(function* (home: string, output?: string) {
  return yield* verify(home, output).pipe(
    Effect.mapError((error) =>
      error._tag === "PaperkiteRecoveryError"
        ? error
        : refuse(
            "Cannot read the recovery set or write a new inventory. Check permissions and destination.",
          ),
    ),
  );
});
