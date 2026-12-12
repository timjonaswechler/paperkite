import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { firstGitOperation } from "./checkBackendBundle.ts";
import { checkEntry, checkDependencies } from "./checkPrGraph.ts";

it("recognizes emitted Git probes without treating comments or compatibility labels as calls", () => {
  for (const expression of [
    'spawnAndCollect("git", make$109("git", ["rev-parse", "--show-toplevel"]));',
    '_Te(resolvedBinary, ["-c", "core.fsmonitor=", "worktree", "list", "--porcelain"]);',
    'NodeChildProcess.execFileSync("/usr/bin/xcrun", ["--find", "git"]);',
    'resolveExecutable("git.exe", "win32", environment);',
  ]) {
    expect(firstGitOperation("server.mjs", `// compiled chunk\n${expression}`)).toBe(2);
  }
  expect(
    firstGitOperation(
      "server.mjs",
      '// ChildProcess.make("git", ["status"])\nconst oldKind = Literal("git");\nspawn("node", ["--version"]);',
    ),
  ).toBeUndefined();
});

const fixture = Effect.fn("PrGraphTest.fixture")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "paperkite-pr-graph-" });
  const write = Effect.fn("PrGraphTest.write")(function* (file: string, text: string) {
    const target = path.join(root, file);
    yield* fs.makeDirectory(path.dirname(target), { recursive: true });
    yield* fs.writeFileString(target, text);
  });
  yield* write(
    "apps/web/tsconfig.json",
    JSON.stringify({
      compilerOptions: {
        jsx: "react-jsx",
        paths: { "~/*": ["./src/*"] },
      },
    }),
  );
  yield* write("apps/server/tsconfig.json", "{}");
  return { root, write };
});

it.effect(
  "follows real workspace package exports instead of hiding legacy identity behind an external edge",
  () =>
    Effect.gen(function* () {
      const { root, write } = yield* fixture();
      yield* write(
        "node_modules/@t3tools/helper/package.json",
        JSON.stringify({
          name: "@t3tools/helper",
          type: "module",
          exports: { ".": "./src/index.ts" },
        }),
      );
      yield* write("packages/client-runtime/src/state/connections.ts", "export const value = 7;");
      yield* write(
        "node_modules/@t3tools/helper/src/index.ts",
        'export { value } from "' + root + '/packages/client-runtime/src/state/connections.ts";',
      );
      yield* write(
        "apps/web/src/main.ts",
        'import { value } from "@t3tools/helper"; export { value };',
      );
      const error = yield* checkEntry(root, "apps/web/src/main.ts", "web").pipe(Effect.flip);
      expect(error._tag).toBe("SingleServerGraphError");
      if (error._tag === "SingleServerGraphError") {
        expect(error.modules).toContain("packages/client-runtime/src/state/connections.ts");
        expect(error.paths[0]).toEqual([
          "apps/web/src/main.ts",
          "node_modules/@t3tools/helper/src/index.ts",
          "packages/client-runtime/src/state/connections.ts",
        ]);
      }
      yield* write("node_modules/@t3tools/helper/src/index.ts", "export const value = 9;");
      expect(yield* checkEntry(root, "apps/web/src/main.ts", "web")).toBeGreaterThan(1);
      yield* write(
        "apps/web/src/main.ts",
        'import { value } from "@t3tools/missing"; export { value };',
      );
      expect(
        yield* checkEntry(root, "apps/web/src/main.ts", "web").pipe(Effect.flip),
      ).toMatchObject({
        _tag: "GraphResolutionError",
      });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "rejects desktop and managed-device entry points while preserving browser and audio code",
  () =>
    Effect.gen(function* () {
      const { root, write } = yield* fixture();
      for (const [surface, module] of [
        ["server", "preview/DesktopBrowserChannel.ts"],
        ["server", "preview/PreviewTunnel.ts"],
        ["server", "desktopUpdate/DesktopAppUpdate.ts"],
        ["server", "resourceTelemetry/DesktopTelemetryReceiver.ts"],
        ["server", "provider/ProviderHostPathWatcher.ts"],
        ["server", "cli/app.ts"],
        ["server", "cli/consoleStdin.ts"],
        ["server", "bootstrap.ts"],
        ["server", "launcherWatch.ts"],
        ["web", "state/desktopUpdate.ts"],
        ["web", "components/desktopUpdate.logic.ts"],
        ["web", "components/desktopUpdate.toast.tsx"],
        ["server", "device/DeviceService.ts"],
        ["server", "device/DeviceHubProxy.ts"],
        ["server", "device/localSshDeviceHost.ts"],
        ["server", "mcp/toolkits/device/handlers.ts"],
        ["web", "components/device/DevicePanel.tsx"],
        ["web", "components/settings/SimlockDeviceHostEditor.tsx"],
        ["web", "state/device.ts"],
        ["web", "routes/_chat.settings.devices.tsx"],
      ] as const) {
        yield* write(
          `apps/${surface}/src/${module}`,
          'throw new Error("must never acquire"); export const value = 1;',
        );
        yield* write(
          `apps/${surface}/src/main.ts`,
          `export const load = () => import("./${module}");`,
        );
        expect(
          yield* checkEntry(root, `apps/${surface}/src/main.ts`, surface).pipe(Effect.flip),
        ).toMatchObject({
          _tag: "PullRequestGraphError",
          modules: [`apps/${surface}/src/${module}`],
        });
      }
      for (const module of ["browser/BrowserDeviceToolbar.tsx", "speech/microphoneOrder.ts"]) {
        yield* write(`apps/web/src/${module}`, "export const value = 1;");
        yield* write("apps/web/src/main.ts", `export { value } from "./${module}";`);
        expect(yield* checkEntry(root, "apps/web/src/main.ts", "web")).toBeGreaterThan(1);
      }
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("finds transitive alias/dynamic PR imports but permits erased compatibility types", () =>
  Effect.gen(function* () {
    const { root, write } = yield* fixture();
    yield* write("apps/web/src/bootstrap.ts", 'export const boot = import("~/bridge");');
    yield* write("apps/web/src/bridge.ts", 'export { value } from "./state/pullRequests";');
    yield* write(
      "apps/web/src/state/pullRequests.ts",
      'export const value = "pr"; export type Pr = string;',
    );
    expect(
      yield* checkEntry(root, "apps/web/src/bootstrap.ts", "web").pipe(Effect.flip),
    ).toMatchObject({
      _tag: "PullRequestGraphError",
      modules: ["apps/web/src/state/pullRequests.ts"],
    });
    yield* write(
      "apps/web/src/bridge.ts",
      'import url from "./state/pullRequests.ts?worker&url"; export { url };',
    );
    const resource = yield* checkEntry(root, "apps/web/src/bootstrap.ts", "web").pipe(Effect.flip);
    expect(resource._tag).toBe("PullRequestGraphError");
    if (resource._tag === "PullRequestGraphError") {
      expect(resource.modules).toContain("apps/web/src/state/pullRequests.ts");
    }
    yield* write(
      "apps/web/src/bridge.ts",
      'import type { Pr } from "./state/pullRequests"; export const value: Pr = "document";',
    );
    expect(yield* checkEntry(root, "apps/web/src/bootstrap.ts", "web")).toBeGreaterThan(0);
    yield* write("apps/web/src/bridge.ts", 'export { value } from "./missing";');
    expect(
      yield* checkEntry(root, "apps/web/src/bootstrap.ts", "web").pipe(Effect.flip),
    ).toMatchObject({ _tag: "GraphResolutionError" });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "rejects retired HTTP and web Connect entrypoints while permitting erased compatibility types",
  () =>
    Effect.gen(function* () {
      const { root, write } = yield* fixture();
      yield* write("apps/server/src/bridge.ts", 'export const value = import("./cloud/http");');
      yield* write("apps/server/src/cloud/http.ts", 'export const value = "retired";');
      expect(
        yield* checkEntry(root, "apps/server/src/bridge.ts", "server").pipe(Effect.flip),
      ).toMatchObject({ _tag: "ConnectGraphError", modules: ["apps/server/src/cloud/http.ts"] });
      yield* write(
        "apps/web/src/bridge.ts",
        'export { value } from "./components/auth/PairingRouteSurface";',
      );
      yield* write(
        "apps/web/src/components/auth/PairingRouteSurface.tsx",
        'export const value = "retired"; export type Legacy = string;',
      );
      expect(
        yield* checkEntry(root, "apps/web/src/bridge.ts", "web").pipe(Effect.flip),
      ).toMatchObject({
        _tag: "ConnectGraphError",
        modules: ["apps/web/src/components/auth/PairingRouteSurface.tsx"],
      });
      yield* write(
        "apps/web/src/bridge.ts",
        'import type { Legacy } from "./components/auth/PairingRouteSurface"; export const value: Legacy = "local";',
      );
      expect(yield* checkEntry(root, "apps/web/src/bridge.ts", "web")).toBeGreaterThan(0);
      yield* write("apps/web/src/bridge.ts", 'export { value } from "./routes/pair";');
      yield* write("apps/web/src/routes/pair.tsx", 'export const value = "retired";');
      expect(
        yield* checkEntry(root, "apps/web/src/bridge.ts", "web").pipe(Effect.flip),
      ).toMatchObject({ _tag: "ConnectGraphError", modules: ["apps/web/src/routes/pair.tsx"] });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("rejects authentication controllers and login routes but permits erased SDK types", () =>
  Effect.gen(function* () {
    const { root, write } = yield* fixture();
    yield* write("apps/server/src/bridge.ts", 'export { value } from "./auth/http";');
    yield* write(
      "apps/server/src/auth/http.ts",
      'export const value = "auth"; export type Legacy = string;',
    );
    expect(
      yield* checkEntry(root, "apps/server/src/bridge.ts", "server").pipe(Effect.flip),
    ).toMatchObject({
      _tag: "AuthenticationGraphError",
      modules: ["apps/server/src/auth/http.ts"],
    });
    yield* write(
      "apps/server/src/bridge.ts",
      'import type { Legacy } from "./auth/http"; export const value: Legacy = "public";',
    );
    expect(yield* checkEntry(root, "apps/server/src/bridge.ts", "server")).toBeGreaterThan(0);
    yield* write("apps/web/src/bridge.ts", 'export const value = import("./routes/login");');
    yield* write("apps/web/src/routes/login.tsx", 'export const value = "login";');
    expect(
      yield* checkEntry(root, "apps/web/src/bridge.ts", "web").pipe(Effect.flip),
    ).toMatchObject({
      _tag: "AuthenticationGraphError",
      modules: ["apps/web/src/routes/login.tsx"],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "rejects Cloud/Peer constructors through reexports and dynamic imports, but not historical types",
  () =>
    Effect.gen(function* () {
      const { root, write } = yield* fixture();
      for (const target of ["peer/PeerMcpClient", "cloud/CloudLink", "relay/AgentAwarenessRelay"]) {
        yield* write("apps/server/src/main.ts", 'export { load } from "./bridge";');
        yield* write(
          "apps/server/src/bridge.ts",
          `export const load = () => import("./${target}");`,
        );
        yield* write(
          `apps/server/src/${target}.ts`,
          "export const service = 1; export type History = string;",
        );
        expect(
          yield* checkEntry(root, "apps/server/src/main.ts", "server").pipe(Effect.flip),
        ).toMatchObject({
          _tag: "CloudPeerGraphError",
          paths: [
            [
              "apps/server/src/main.ts",
              "apps/server/src/bridge.ts",
              `apps/server/src/${target}.ts`,
            ],
          ],
        });
        yield* write(
          "apps/server/src/bridge.ts",
          `import type { History } from "./${target}"; export const load: History = "saved";`,
        );
        expect(yield* checkEntry(root, "apps/server/src/main.ts", "server")).toBeGreaterThan(0);
      }
      yield* write("apps/web/src/main.ts", 'export const load = () => import("@clerk/react");');
      expect(
        yield* checkEntry(root, "apps/web/src/main.ts", "web").pipe(Effect.flip),
      ).toMatchObject({
        _tag: "CloudPeerGraphError",
        modules: ["@clerk/react"],
      });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("keeps the multi-server catalog state outside the current-server application", () =>
  Effect.gen(function* () {
    const { root, write } = yield* fixture();
    yield* write(
      "packages/client-runtime/src/state/connections.ts",
      "export const catalog = 1; export type CacheNamespace = string;",
    );
    yield* write(
      "apps/web/src/main.ts",
      'export { catalog } from "../../../packages/client-runtime/src/state/connections";',
    );
    expect(yield* checkEntry(root, "apps/web/src/main.ts", "web").pipe(Effect.flip)).toMatchObject({
      _tag: "SingleServerGraphError",
      modules: ["packages/client-runtime/src/state/connections.ts"],
    });
    yield* write(
      "apps/web/src/main.ts",
      'import type { CacheNamespace } from "../../../packages/client-runtime/src/state/connections"; export const namespace: CacheNamespace = "private-instance";',
    );
    expect(yield* checkEntry(root, "apps/web/src/main.ts", "web")).toBeGreaterThan(0);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("excludes native database initialization and identity DDL from the product graph", () =>
  Effect.gen(function* () {
    const { root, write } = yield* fixture();
    const entry = "apps/server/src/main.ts";
    const bridge = "apps/server/src/bridge.ts";
    yield* write(entry, 'export { load } from "./bridge";');
    for (const module of [
      "persistence/Sqlite.ts",
      "persistence/Migrations.ts",
      "persistence/initializeV2Database.ts",
      "persistence/reconcileV2PreviewMigration.ts",
      "persistence/Migrations/070_PeerLinks.ts",
      "persistence/Migrations/071_PeerLinkFence.ts",
      "persistence/Migrations/072_WaitingLinkRequestIndex.ts",
      "persistence/Migrations/110_Workflows.ts",
    ]) {
      const target = `apps/server/src/${module}`;
      yield* write(target, "export const value = 1; export type NativeHistory = string;");
      yield* write(bridge, `export const load = () => import("./${module}");`);
      expect(yield* checkEntry(root, entry, "server").pipe(Effect.result)).toMatchObject({
        _tag: "Failure",
        failure: {
          _tag: "SingleServerGraphError",
          modules: [target],
          paths: [[entry, bridge, target]],
        },
      });
      yield* write(
        bridge,
        `import type { NativeHistory } from "./${module}"; export const load: NativeHistory = "product";`,
      );
      expect(yield* checkEntry(root, entry, "server")).toBeGreaterThan(0);
    }
    for (const module of [
      "SqliteCore",
      "MigrationRunner",
      "CoreMigrationCatalog",
      "ProductSqlite",
    ]) {
      yield* write(`apps/server/src/persistence/${module}.ts`, "export const value = 1;");
      yield* write(bridge, `export const load = () => import("./persistence/${module}.ts");`);
      expect(yield* checkEntry(root, entry, "server")).toBeGreaterThan(1);
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("rejects removed provider package imports but permits plain links and erased types", () =>
  Effect.gen(function* () {
    const { root, write } = yield* fixture();
    for (const specifier of [
      "@t3tools/source-control-gitlab/server/driver",
      "@t3tools/source-control-github/server/driver",
      "@t3tools/source-control-github/shared/definition",
      "@t3tools/source-control-github",
      "@t3tools/source-control-azure-devops/shared/definition",
      "@t3tools/source-control-bitbucket",
      "@t3tools/source-control-cursor-origin/server/driver",
      "@t3tools/source-control-forgejo/shared/definition",
      "@t3tools/source-control-gitcafe/shared/definition",
      "@t3tools/source-control-tanstack-source/server/driver",
      "@t3tools/issue-tracker-linear/shared/issueUrl",
    ]) {
      yield* write(
        "apps/server/src/main.ts",
        `export const load = () => import(${JSON.stringify(specifier)});`,
      );
      expect(
        yield* checkEntry(root, "apps/server/src/main.ts", "server").pipe(Effect.flip),
      ).toMatchObject({ _tag: "ProviderGraphError", modules: [specifier] });
    }
    for (const name of [
      "source-control-github",
      "source-control-gitlab",
      "source-control-azure-devops",
      "source-control-bitbucket",
      "source-control-cursor-origin",
      "source-control-forgejo",
      "source-control-gitcafe",
      "source-control-tanstack-source",
      "issue-tracker-linear",
    ]) {
      yield* write(
        `packages/${name}/src/server/driver.ts`,
        "export const driver = 1; export type LegacyDriver = number;",
      );
      yield* write(
        "apps/server/src/main.ts",
        `export { driver } from "../../../packages/${name}/src/server/driver";`,
      );
      expect(
        yield* checkEntry(root, "apps/server/src/main.ts", "server").pipe(Effect.flip),
      ).toMatchObject({
        _tag: "ProviderGraphError",
        modules: [`packages/${name}/src/server/driver.ts`],
      });
    }
    yield* write(
      "apps/server/src/main.ts",
      'import type { LegacyDriver } from "../../../packages/source-control-github/src/server/driver"; export const plainLink: string = "https://github.com/example/docs";',
    );
    expect(yield* checkEntry(root, "apps/server/src/main.ts", "server")).toBeGreaterThan(0);
    yield* write(
      "apps/web/src/bootstrap.ts",
      'export { prompt } from "./components/GitHubStarPrompt";',
    );
    yield* write("apps/web/src/components/GitHubStarPrompt.tsx", "export const prompt = 1;");
    expect(
      yield* checkEntry(root, "apps/web/src/bootstrap.ts", "web").pipe(Effect.flip),
    ).toMatchObject({
      _tag: "ProviderGraphError",
      modules: ["apps/web/src/components/GitHubStarPrompt.tsx"],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live(
  "rejects every transitive removed provider dependency while allowing unreachable upstream sources",
  () =>
    Effect.gen(function* () {
      const { root, write } = yield* fixture();
      yield* write("package.json", '{"name":"fixture","private":true}');
      yield* write("pnpm-workspace.yaml", "packages:\n  - apps/*\n  - packages/*\n");
      yield* write(
        "apps/server/package.json",
        '{"name":"t3","dependencies":{"definitions":"workspace:*"}}',
      );
      yield* write(
        "apps/web/package.json",
        '{"name":"@t3tools/web","dependencies":{"definitions":"workspace:*"}}',
      );
      for (const name of [
        "@t3tools/source-control-gitlab",
        "@t3tools/source-control-github",
        "@t3tools/source-control-azure-devops",
        "@t3tools/source-control-bitbucket",
        "@t3tools/source-control-cursor-origin",
        "@t3tools/source-control-forgejo",
        "@t3tools/source-control-gitcafe",
        "@t3tools/source-control-tanstack-source",
        "@t3tools/issue-tracker-linear",
      ]) {
        yield* write(
          `packages/${name.slice("@t3tools/".length)}/package.json`,
          JSON.stringify({ name }),
        );
        yield* write(
          "packages/definitions/package.json",
          JSON.stringify({
            name: "definitions",
            dependencies: { [name]: "workspace:*" },
          }),
        );
        expect(yield* checkDependencies(root).pipe(Effect.flip)).toMatchObject({
          _tag: "ProviderGraphError",
          modules: [name],
        });
      }
      yield* write(
        "packages/definitions/package.json",
        '{"name":"definitions","dependencies":{"t3":"workspace:*"}}',
      );
      expect(yield* checkDependencies(root)).toBe(3);
      const native = yield* ChildProcessSpawner.ChildProcessSpawner;
      const unsuccessful = ChildProcessSpawner.make((command) =>
        native.spawn(command).pipe(
          Effect.map((handle) => ({
            ...handle,
            exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(1)),
          })),
        ),
      );
      expect(
        yield* checkDependencies(root).pipe(
          Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, unsuccessful),
          Effect.flip,
        ),
      ).toMatchObject({ _tag: "GraphResolutionError" });
      yield* write("apps/web/package.json", '{"name":"detached-web"}');
      expect(yield* checkDependencies(root).pipe(Effect.flip)).toMatchObject({
        _tag: "GraphResolutionError",
      });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("rejects issue implementations and account forms without constructing them", () =>
  Effect.gen(function* () {
    const { root, write } = yield* fixture();
    for (const [surface, module] of [
      ["server", "issue/IssueService.ts"],
      ["server", "issue/IssueTrackerConnections.ts"],
      ["server", "orchestration-v2/ThreadIssueService.ts"],
      ["server", "mcp/toolkits/issues/handlers.ts"],
      ["web", "components/issue/IssueDetailPanel.tsx"],
      ["web", "components/settings/SourceControlSettings.tsx"],
      ["web", "components/settings/IssueTrackerSettings.tsx"],
    ] as const) {
      yield* write(`apps/${surface}/src/${module}`, "export const value = 1;");
      yield* write(`apps/${surface}/src/main.ts`, `export { value } from "./${module}";`);
      expect(
        yield* checkEntry(root, `apps/${surface}/src/main.ts`, surface).pipe(Effect.flip),
      ).toMatchObject({ _tag: "IssueGraphError", modules: [`apps/${surface}/src/${module}`] });
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("rejects direct and transitive Git implementation roots, not erased history types", () =>
  Effect.gen(function* () {
    const { root, write } = yield* fixture();
    for (const module of [
      "vcs/GitVcsDriver.ts",
      "vcs/VcsProcess.ts",
      "git/GitManager.ts",
      "workspace/restoreMissingWorktree.ts",
      "workspace/TaskFolders.ts",
      "checkpointing/CheckpointStore.ts",
      "project/ProjectCloneTracker.ts",
      "mcp/toolkits/worktree/handlers.ts",
    ]) {
      yield* write(
        `apps/server/src/${module}`,
        "export const value = 1; export type History = string;",
      );
      yield* write("apps/server/src/main.ts", `export { value } from "./${module}";`);
      expect(
        yield* checkEntry(root, "apps/server/src/main.ts", "server").pipe(Effect.flip),
      ).toMatchObject({ _tag: "GitGraphError", modules: [`apps/server/src/${module}`] });
    }
    yield* write(
      "apps/server/src/main.ts",
      'import type { History } from "./vcs/GitVcsDriver.ts"; export const history: History = "opaque";',
    );
    expect(yield* checkEntry(root, "apps/server/src/main.ts", "server")).toBeGreaterThan(0);
    // An inline type specifier keeps the module's side effects under verbatimModuleSyntax.
    yield* write("apps/server/tsconfig.json", '{"compilerOptions":{"verbatimModuleSyntax":true}}');
    yield* write(
      "apps/server/src/main.ts",
      'import { type History } from "./vcs/GitVcsDriver.ts"; export const history: History = "opaque";',
    );
    expect(
      yield* checkEntry(root, "apps/server/src/main.ts", "server").pipe(Effect.flip),
    ).toMatchObject({
      _tag: "GitGraphError",
      modules: ["apps/server/src/vcs/GitVcsDriver.ts"],
      paths: [["apps/server/src/main.ts", "apps/server/src/vcs/GitVcsDriver.ts"]],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  "rejects literal Git processes outside named Git modules but permits help text and types",
  () =>
    Effect.gen(function* () {
      const { root, write } = yield* fixture();
      const entry = "apps/server/src/main.ts";
      for (const source of [
        'export const request = {command: "git", args: ["status"]};',
        'import * as ChildProcess from "effect/process/ChildProcess"; export const request = ChildProcess.make("git", ["status"]);',
        'import * as ChildProcess from "node:child_process"; export const child = ChildProcess.spawn("/usr/bin/git", ["status"]);',
      ]) {
        yield* write(entry, source);
        expect(yield* checkEntry(root, entry, "server").pipe(Effect.flip)).toMatchObject({
          _tag: "GitGraphError",
          modules: [entry],
        });
      }
      yield* write(
        entry,
        [
          "export const hint = 'Example: ChildProcess.make(\\\"git\\\")';",
          'export type Metadata = { command: "git" };',
          '// ChildProcess.make("git") is documentation only.',
        ].join("\n"),
      );
      expect(yield* checkEntry(root, entry, "server")).toBeGreaterThan(0);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live("rejects a Git-backed native finder even when hidden behind createRequire", () =>
  Effect.gen(function* () {
    const { root, write } = yield* fixture();
    yield* write("package.json", '{"name":"fixture","private":true}');
    yield* write("pnpm-workspace.yaml", "packages:\n  - apps/*\n  - packages/*\n");
    yield* write(
      "apps/server/package.json",
      '{"name":"t3","dependencies":{"@ff-labs/fff-node":"workspace:*"}}',
    );
    yield* write("apps/web/package.json", '{"name":"@t3tools/web"}');
    yield* write("packages/finder/package.json", '{"name":"@ff-labs/fff-node"}');
    expect(yield* checkDependencies(root).pipe(Effect.flip)).toMatchObject({
      _tag: "GitGraphError",
      modules: ["@ff-labs/fff-node"],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect("detects server worker imports even without constructing the worker", () =>
  Effect.gen(function* () {
    const { root, write } = yield* fixture();
    yield* write(
      "apps/server/src/main.ts",
      'export const worker = import("./orchestration-v2/PullRequestWatchReactor");',
    );
    yield* write(
      "apps/server/src/orchestration-v2/PullRequestWatchReactor.ts",
      "export const start = () => {};",
    );
    expect(
      yield* checkEntry(root, "apps/server/src/main.ts", "server").pipe(Effect.flip),
    ).toMatchObject({
      _tag: "PullRequestGraphError",
      modules: ["apps/server/src/orchestration-v2/PullRequestWatchReactor.ts"],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
