import { assert, it } from "@effect/vitest";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { CommandId, GitUnavailableError, ProjectId, ThreadId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as Scope from "effect/Scope";

import * as ServerConfig from "../config.ts";
import * as RuntimeLayer from "../orchestration-v2/runtimeLayer.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as WorkspacePaths from "../workspace/WorkspacePaths.ts";
import * as ProjectEnrichmentService from "./ProjectEnrichmentService.ts";
import * as ProjectFaviconResolver from "./ProjectFaviconResolver.ts";
import * as ProjectService from "./ProjectService.ts";
import * as ManagedProjectFolders from "./ManagedProjectFolders.ts";

const layerEnrichment = ProjectEnrichmentService.layer.pipe(
  Layer.provide(
    Layer.succeed(ProjectFaviconResolver.ProjectFaviconResolver, {
      invalidate: () => Effect.void,
      resolvePath: () => Effect.succeed(null),
    }),
  ),
);

const layer = (baseDir: string) =>
  ManagedProjectFolders.layer.pipe(
    Layer.provideMerge(RuntimeLayer.layerProjectService),
    Layer.provideMerge(layerEnrichment),
    Layer.provideMerge(WorkspacePaths.layer),
    Layer.provideMerge(SqlitePersistence.layerMemory),
    Layer.provideMerge(ServerSettings.layerTest()),
    Layer.provideMerge(ServerConfig.layerTest(baseDir, baseDir)),
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );

const withScratch = <A, E>(
  body: (input: {
    readonly baseDir: string;
  }) => Effect.Effect<
    A,
    E,
    | ManagedProjectFolders.ManagedProjectFolders
    | ProjectService.ProjectService
    | NodeServices.NodeServices
    | Scope.Scope
  >,
) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-managed-folders-" });
    return yield* body({ baseDir }).pipe(Effect.provide(layer(baseDir)));
  }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)));

const requireRoot = Effect.gen(function* () {
  const scratch = yield* ManagedProjectFolders.ManagedProjectFolders;
  return Option.getOrThrow(yield* scratch.scratchRoot);
});

it.effect("offers Scratch without probing Git or changing existing checkout markers", () =>
  withScratch(({ baseDir }) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const marker = path.join(baseDir, ".git");
      yield* fileSystem.writeFileString(marker, "inert existing checkout marker");
      assert.equal(yield* requireRoot, path.resolve(baseDir, "scratch"));
      assert.equal(yield* requireRoot, path.resolve(baseDir, "scratch"));
      const scratch = yield* ManagedProjectFolders.ManagedProjectFolders;
      const { projectId } = yield* scratch.ensureScratchProject;
      assert.isTrue(yield* scratch.isScratchProject(projectId));
      assert.equal(yield* fileSystem.readFileString(marker), "inert existing checkout marker");
    }),
  ),
);

it.effect("creates one Scratch project, even for concurrent first requests", () =>
  withScratch(() =>
    Effect.gen(function* () {
      const scratch = yield* ManagedProjectFolders.ManagedProjectFolders;
      const projects = yield* ProjectService.ProjectService;
      const racers = yield* Effect.all(
        Array.from({ length: 8 }, () => scratch.ensureScratchProject),
        { concurrency: "unbounded" },
      );
      const again = yield* scratch.ensureScratchProject;
      assert.deepEqual(
        new Set(racers.map((result) => result.projectId)),
        new Set([again.projectId]),
      );

      const snapshot = yield* projects.snapshot;
      const root = yield* requireRoot;
      const scratchProjects = snapshot.projects.filter((project) => project.workspaceRoot === root);
      assert.lengthOf(scratchProjects, 1);
      assert.equal(scratchProjects[0]?.title, "No project");
      assert.deepEqual(scratchProjects[0]?.projectIcon, {
        kind: "lucide",
        name: "message-square-dashed",
        color: "gray",
      });
    }),
  ),
);

it.effect("recreates the Scratch folder after it is deleted", () =>
  withScratch(() =>
    Effect.gen(function* () {
      const scratch = yield* ManagedProjectFolders.ManagedProjectFolders;
      const fileSystem = yield* FileSystem.FileSystem;
      const { projectId } = yield* scratch.ensureScratchProject;
      const root = yield* requireRoot;
      yield* fileSystem.remove(root, { recursive: true });

      assert.equal((yield* scratch.ensureScratchProject).projectId, projectId);
      assert.isTrue(yield* fileSystem.exists(root));

      yield* fileSystem.remove(root, { recursive: true });
      const folder = yield* scratch.folderForThread({
        projectId,
        threadId: ThreadId.make("thread-after-delete"),
        text: "Still works",
      });
      assert.isTrue(yield* fileSystem.exists(Option.getOrThrow(folder)));
    }),
  ),
);

it.effect("gives each Scratch thread its own folder, named from its message", () =>
  withScratch(() =>
    Effect.gen(function* () {
      const scratch = yield* ManagedProjectFolders.ManagedProjectFolders;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { projectId } = yield* scratch.ensureScratchProject;
      const root = yield* requireRoot;
      const text = "Convert these PNGs to WebP, please!";
      const first = Option.getOrThrow(
        yield* scratch.folderForThread({
          projectId,
          threadId: ThreadId.make("thread:a:0123456789abcdef"),
          text,
        }),
      );
      const second = Option.getOrThrow(
        yield* scratch.folderForThread({
          projectId,
          threadId: ThreadId.make("thread:b:0123456789abcdef"),
          text,
        }),
      );

      const third = Option.getOrThrow(
        yield* scratch.folderForThread({
          projectId,
          threadId: ThreadId.make("thread:b0123456789abcdef"),
          text,
        }),
      );

      assert.equal(new Set([first, second, third]).size, 3);
      for (const folder of [first, second, third]) {
        assert.equal(path.dirname(folder), root);
        assert.match(path.basename(folder), /^\d{4}-\d{2}-\d{2}-convert-these-pngs-to-webp-/);
        assert.isTrue(yield* fileSystem.exists(folder));
      }

      const pasted = Option.getOrThrow(
        yield* scratch.folderForThread({
          projectId,
          threadId: ThreadId.make("thread-pasted"),
          text: `${"word ".repeat(10_000)}../../etc`,
        }),
      );
      assert.equal(path.dirname(pasted), root);
      assert.isAtMost(path.basename(pasted).length, 80);

      const accented = Option.getOrThrow(
        yield* scratch.folderForThread({
          projectId,
          threadId: ThreadId.make("thread-diacritics"),
          text: "tìm kiếm skill",
        }),
      );
      assert.match(path.basename(accented), /^\d{4}-\d{2}-\d{2}-tim-kiem-skill-/);
    }),
  ),
);

it.effect("leaves threads in other projects alone", () =>
  withScratch(({ baseDir }) =>
    Effect.gen(function* () {
      const scratch = yield* ManagedProjectFolders.ManagedProjectFolders;
      const projects = yield* ProjectService.ProjectService;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { projectId: scratchId } = yield* scratch.ensureScratchProject;
      const other = yield* projects.create({
        commandId: CommandId.make("command:other"),
        projectId: ProjectId.make("project:other"),
        title: "Other",
        workspaceRoot: path.join(baseDir, "other"),
        createWorkspaceRootIfMissing: true,
      });

      const folder = yield* scratch.folderForThread({
        projectId: other.id,
        threadId: ThreadId.make("thread-other"),
        text: "Hello",
      });
      assert.isTrue(Option.isNone(folder));
      assert.deepEqual(yield* fileSystem.readDirectory(yield* requireRoot), []);
      assert.isTrue(yield* scratch.isScratchProject(scratchId));
      assert.isFalse(yield* scratch.isScratchProject(other.id));
    }),
  ),
);

it.effect("still knows No project when its folder is the target of a symlinked Scratch", () =>
  withScratch(({ baseDir }) =>
    Effect.gen(function* () {
      const scratch = yield* ManagedProjectFolders.ManagedProjectFolders;
      const projects = yield* ProjectService.ProjectService;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* requireRoot;
      const target = path.join(baseDir, "visible-chats");
      yield* fileSystem.makeDirectory(target);
      yield* fileSystem.symlink(target, root);
      const { projectId } = yield* scratch.ensureScratchProject;
      yield* projects.update({
        commandId: CommandId.make("command:point-at-target"),
        projectId,
        workspaceRoot: target,
      });

      assert.isTrue(yield* scratch.isScratchProject(projectId));
      assert.equal((yield* scratch.ensureScratchProject).projectId, projectId);
      assert.deepStrictEqual(yield* scratch.scratchRoot, Option.some(target));
    }),
  ),
);

it.effect.each([
  { layout: "scaffold-and-suffix", names: ["Pinball Stats", "pinball stats"] },
  { layout: "parallel", names: ["Race", "Race", "Race", "Race"] },
  { layout: "commit-identity-missing", names: ["No Identity"] },
  { layout: "git-missing", names: ["T3Code Test"] },
  { layout: "conflicting-owner", names: ["Taken"] },
  { layout: "store-rejected", names: ["Rejected"] },
  { layout: "cancelled-scaffold", names: ["Cancelled"] },
])(
  "rejects named project $layout before acquisition or filesystem/project changes",
  ({ layout, names }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-named-unavailable-" });
      const root = path.join(baseDir, "projects");
      yield* fs.makeDirectory(root);
      const unrelated = path.join(root, "unrelated.txt");
      yield* fs.writeFileString(unrelated, "unrelated project data");
      const taken = path.join(root, "taken");
      if (layout === "conflicting-owner") {
        yield* fs.makeDirectory(taken);
        yield* fs.writeFileString(path.join(taken, "README.md"), "owned by another project");
      }
      const before = yield* fs.readDirectory(root);
      const calls: string[] = [];
      const acquisitions: string[] = [];
      const denied = (operation: string) => {
        calls.push(operation);
        return Effect.die(new Error("Named project attempted " + operation));
      };
      const observedFs = new Proxy(fs, {
        get(target, key, receiver) {
          const value = Reflect.get(target, key, receiver);
          return typeof value === "function"
            ? () => Effect.suspend(() => denied("fs:" + String(key)))
            : value;
        },
      });
      const config = yield* ServerConfig.ServerConfig.pipe(
        Effect.provide(ServerConfig.layerTest(baseDir, baseDir)),
      );
      const dependencies = Layer.mergeAll(
        Layer.succeed(ServerConfig.ServerConfig, config),
        Layer.succeed(FileSystem.FileSystem, observedFs),
        Layer.succeed(Path.Path, path),
        Layer.mock(SecureRandom.SecureRandom)({ uuidV4: () => denied("uuid") }),
        Layer.mock(ProjectService.ProjectService)({
          create: () => denied("project.create"),
          bootstrap: () => denied("project.bootstrap"),
          update: () => denied("project.update"),
          getById: () => denied("project.getById"),
          getByWorkspaceRoot: () => denied("project.getByWorkspaceRoot"),
        }),
      );
      const resourceKeys = new Set([
        "t3/git/GitWorkflowService",
        "t3/vcs/GitVcsDriver",
        "t3/vcs/VcsProcess",
        "t3/vcs/VcsDriverRegistry",
        "t3/workspace/TaskFolders",
      ]);
      class ObservedServices extends Map<string, unknown> {
        override get(key: string) {
          if (resourceKeys.has(key)) {
            acquisitions.push(key);
            throw new Error("Named project acquired " + key);
          }
          return super.get(key);
        }
      }
      const built = yield* Layer.build(dependencies);
      const guarded = Context.makeUnsafe<Layer.Success<typeof dependencies> | Scope.Scope>(
        new ObservedServices(Context.merge(yield* Effect.context<Scope.Scope>(), built).mapUnsafe),
      );
      const exits = yield* Effect.gen(function* () {
        const context = yield* Layer.build(ManagedProjectFolders.layer);
        const folders = Context.getUnsafe(context, ManagedProjectFolders.ManagedProjectFolders);
        assert.equal(folders.namedProjectsRoot, root);
        return yield* Effect.forEach(
          names,
          (name) => Effect.exit(folders.createNamedProject({ name })),
          {
            concurrency: "unbounded",
          },
        );
      }).pipe(
        Effect.updateContext((_live: Context.Context<Scope.Scope>) => guarded),
        Effect.exit,
      );
      assert.deepEqual(acquisitions, [], "must not acquire Git/task-folder services");
      assert.deepEqual(calls, [], "must not access filesystem, project store or random");
      if (Exit.isFailure(exits)) return yield* Effect.failCause(exits.cause);
      for (const exit of exits.value) {
        if (Exit.isSuccess(exit)) assert.fail("Named project must be unavailable");
        const error = yield* Effect.failCause(exit.cause).pipe(Effect.flip);
        assert.instanceOf(error, GitUnavailableError);
        assert.equal(error.reason, "feature-disabled");
      }
      assert.deepEqual(yield* fs.readDirectory(root), before);
      assert.equal(yield* fs.readFileString(unrelated), "unrelated project data");
      if (layout === "conflicting-owner") {
        assert.equal(
          yield* fs.readFileString(path.join(taken, "README.md")),
          "owned by another project",
        );
      }
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
