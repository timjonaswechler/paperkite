import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, live } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const fixture = Effect.fn("I18nTest.fixture")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "paperkite-i18n-" });
  const workspace = path.resolve(import.meta.dirname, "../..");
  const write = Effect.fn("I18nTest.write")(function* (file: string, value: string) {
    const target = path.join(root, file);
    yield* fs.makeDirectory(path.dirname(target), { recursive: true });
    yield* fs.writeFileString(target, value);
  });
  const run = Effect.fn("I18nTest.run")(function* (command: string, args: string[], cwd: string) {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner.spawn(ChildProcess.make(command, args, { cwd, stdin: "ignore" }));
    return yield* Effect.all(
      {
        code: child.exitCode,
        stdout: child.stdout.pipe(Stream.decodeText(), Stream.mkString),
        stderr: child.stderr.pipe(Stream.decodeText(), Stream.mkString),
      },
      { concurrency: "unbounded" },
    );
  });
  yield* write(
    "scripts/i18n-check.ts",
    yield* fs.readFileString(path.join(workspace, "scripts/i18n-check.ts")),
  );
  yield* write(
    "apps/web/gt.config.json",
    yield* fs.readFileString(path.join(workspace, "apps/web/gt.config.json")),
  );
  yield* write(
    "apps/web/package.json",
    yield* fs.readFileString(path.join(workspace, "apps/web/package.json")),
  );
  // Bound GT's native monorepo version scan to this fixture, not the enclosing checkout.
  yield* write("pnpm-lock.yaml", yield* fs.readFileString(path.join(workspace, "pnpm-lock.yaml")));
  yield* fs.symlink(
    path.join(workspace, "apps/web/node_modules"),
    path.join(root, "apps/web/node_modules"),
  );
  yield* write(
    "apps/web/src/copy.ts",
    'import { msg } from "gt-react"; export const copy = msg("Keep {name}");',
  );
  yield* write(
    "packages/client-runtime/src/copy.ts",
    'import { msg } from "gt-i18n"; export const copy = msg("Shared runtime copy");',
  );
  yield* write(
    "packages/shared/src/copy.ts",
    'import { msg } from "gt-i18n"; export const copy = msg("Shared utility copy");',
  );
  // No Mobile/Desktop fixtures: accidental all-app selection must fail, not silently pass.
  const generate = () => run("node_modules/.bin/gt", ["generate"], path.join(root, "apps/web"));
  const check = () => run("node", [path.join(root, "scripts/i18n-check.ts")], root);
  const readCatalog = Effect.fn("I18nTest.readCatalog")(function* (locale: string) {
    return JSON.parse(
      yield* fs.readFileString(path.join(root, `apps/web/src/i18n/translations/${locale}.json`)),
    ) as Record<string, unknown>;
  });
  const writeCatalog = (locale: string, value: Record<string, unknown>) =>
    write(`apps/web/src/i18n/translations/${locale}.json`, JSON.stringify(value));
  expect((yield* generate()).code).toBe(0);
  return { write, generate, check, readCatalog, writeCatalog };
});

live(
  "checks Web plus both shared source roots and rejects missing, stale and changed English",
  () =>
    Effect.gen(function* () {
      const { write, check, readCatalog, writeCatalog } = yield* fixture();
      const source = yield* readCatalog("en");
      expect(Object.values(source).sort()).toEqual([
        "Keep {name}",
        "Shared runtime copy",
        "Shared utility copy",
      ]);
      expect((yield* check()).code).toBe(0);
      yield* write(
        "apps/web/src/added.ts",
        'import { msg } from "gt-react"; export const copy = msg("New Web copy");',
      );
      yield* writeCatalog("en", { ...source, retired: "Retired Web copy" });
      const drift = yield* check();
      expect(drift.code).toBe(1);
      expect(drift.stderr).toContain('"New Web copy" is missing from en.json');
      expect(drift.stderr).toContain('"Retired Web copy" in en.json is stale');
      const key = Object.keys(source).find((key) => source[key] === "Keep {name}");
      expect(key).toBeDefined();
      yield* writeCatalog("en", { ...source, [key!]: "Wrong source value" });
      const changed = yield* check();
      expect(changed.code).toBe(1);
      expect(changed.stderr).toContain('"Wrong source value", source says "Keep {name}"');
    }).pipe(Effect.provide(NodeServices.layer)),
);

live("regenerates locales without losing surviving translations and detects locale-key drift", () =>
  Effect.gen(function* () {
    const { write, generate, check, readCatalog, writeCatalog } = yield* fixture();
    const english = yield* readCatalog("en");
    const key = Object.keys(english).find((key) => english[key] === "Keep {name}");
    expect(key).toBeDefined();
    yield* writeCatalog("de", { ...english, [key!]: "Behalte {name}", retired: "Veraltet" });
    yield* write(
      "apps/web/src/added.ts",
      'import { msg } from "gt-react"; export const copy = msg("New Web copy");',
    );
    expect((yield* generate()).code).toBe(0);
    const german = yield* readCatalog("de");
    expect(german[key!]).toBe("Behalte {name}");
    expect(german).not.toHaveProperty("retired");
    expect(Object.values(german)).toContain("New Web copy");
    expect((yield* check()).code).toBe(0);
    const { [key!]: _removed, ...incomplete } = german;
    yield* writeCatalog("de", { ...incomplete, retired: "Veraltet" });
    const drift = yield* check();
    expect(drift.code).toBe(1);
    expect(drift.stderr).toContain(`de.json is missing ${key}`);
    expect(drift.stderr).toContain("de.json has retired, which en.json lacks");
  }).pipe(Effect.provide(NodeServices.layer)),
);
