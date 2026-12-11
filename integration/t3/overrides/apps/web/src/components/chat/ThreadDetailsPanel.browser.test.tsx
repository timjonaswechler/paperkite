import { RegistryContext } from "@effect/atom-react";
import { ProjectId, ThreadId, type ThreadPullRequestLink } from "@t3tools/contracts";
import type { ServerConfig, ThreadRef } from "@t3tools/contracts/single-server";
import { it } from "@effect/vitest";
import { expect, vi } from "vite-plus/test";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import * as Option from "effect/Option";
import { AsyncResult, AtomRegistry } from "effect/reactivity";
import { ServerCacheStore } from "@t3tools/client-runtime/single-server/platform/persistence";
import { connectionAtomRuntime } from "../../connection/runtime";
import * as Storage from "../../connection/storage";
import { makeServerConfig } from "../../../test/fakeServer";
import { page } from "vite-plus/test/browser";

const SCRATCH_ROOT = "/home/user/.t3/scratch";

const state = vi.hoisted(() => ({
  workspaceRoot: "",
  folder: "",
  pullRequests: [] as unknown[],
}));

vi.mock(import("~/state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  useProject: ((ref: unknown) =>
    ref === null
      ? null
      : {
          id: "project",
          title: state.workspaceRoot === SCRATCH_ROOT ? "No project" : "plain",
          workspaceRoot: state.workspaceRoot,
          scripts: [],
        }) as never,
  useProjects: (() => []) as never,
  useQuietThreadShell: ((ref: unknown) =>
    ref === null
      ? null
      : {
          id: "thread",
          projectId: "project",
          worktreePath: state.folder,
          branch: null,
          pullRequests: state.pullRequests,
        }) as never,
}));

import { render } from "../../../test/render";
import { useRightPanelStore } from "../../rightPanelStore";
import { appAtomRegistry as sharedRegistry } from "../../rpc/atomRegistry";
import { server, serverConfigAtom } from "../../state/server";
import { PopoverCreateHandle } from "../ui/popover";
import { ChatCanvasContext } from "./ChatCanvasContext";
import { resolveChatCanvasLayout } from "./chatCanvasLayout";
import { ThreadDetailsPanel } from "./ThreadDetailsPanel";

const threadRef: ThreadRef = {
  threadId: ThreadId.make("thread"),
};
const container = { width: 1200, height: 800 };
const placement = { x: 908, y: 0, right: 12, width: 280, height: 400 } as const;
const linkedPullRequest: ThreadPullRequestLink = {
  host: "github.com",
  repository: "pingdotgg/t3code",
  number: 27513,
  url: "https://github.com/pingdotgg/t3code/pull/27513",
  source: "manual",
  linkedAt: "2026-10-30T00:00:00.000Z",
  snapshot: null,
  stack: null,
};

function setup(input: {
  workspaceRoot: string;
  folder: string;
  pullRequests?: ThreadPullRequestLink[];
}) {
  state.workspaceRoot = input.workspaceRoot;
  state.folder = input.folder;
  state.pullRequests = input.pullRequests ?? [];
  useRightPanelStore.setState({ threadPanelVisibilityByThreadKey: {} });
  const anchor = document.createElement("div");
  document.body.append(anchor);
  return {
    anchor: { current: anchor },
    handle: PopoverCreateHandle(),
    [Symbol.dispose]: () => anchor.remove(),
  };
}

const nativeConnectionLayer = sharedRegistry.get(connectionAtomRuntime.layer);
const serverConfigFixture = Effect.fn("test.serverConfigFixture")(function* (
  input: { readonly shared?: boolean; readonly config?: ServerConfig } = {},
) {
  const runtimeScope = yield* Scope.make();
  const loads = new Set<Fiber.Fiber<unknown, unknown>>();
  const hydrated = yield* Deferred.make<void>();
  let cacheRead: Option.Option<ServerConfig> | undefined;
  const nativeLayer = nativeConnectionLayer;
  const observedLayer = Layer.effectContext(
    Effect.gen(function* () {
      const services = yield* Layer.buildWithScope(nativeLayer, runtimeScope);
      const cache = Context.get(services, ServerCacheStore);
      if (input.config !== undefined) {
        yield* cache.saveServerConfig(input.config).pipe(Effect.orDie);
      }
      return Context.add(services, ServerCacheStore, {
        ...cache,
        loadServerConfig: () =>
          Effect.withFiber((fiber) => {
            loads.add(fiber);
            return cache.loadServerConfig().pipe(
              Effect.tap((value) =>
                Effect.sync(() => {
                  cacheRead = value;
                }),
              ),
              Effect.tapError((error) => Deferred.die(hydrated, error)),
            );
          }),
      });
    }),
  );
  const registry =
    input.shared === true
      ? sharedRegistry
      : AtomRegistry.make({ initialValues: [[connectionAtomRuntime.layer, observedLayer]] });
  const name = `${Storage.DATABASE_NAME}:thread-details:${SecureRandom.uuidV4Unsafe()}`;
  const open = IDBFactory.prototype.open.bind(indexedDB);
  const opened = new Set<IDBDatabase>();
  const pending: Promise<void>[] = [];
  // Only this frame's product cache uses a fresh database; prior fixture finalizers keep theirs.
  const spy = vi.spyOn(indexedDB, "open").mockImplementation((database, version) => {
    const request = open(database === Storage.DATABASE_NAME ? name : database, version);
    if (database === Storage.DATABASE_NAME) {
      pending.push(
        new Promise<void>((resolve) => {
          request.addEventListener("success", () => {
            opened.add(request.result);
            resolve();
          });
          request.addEventListener("error", () => resolve());
        }),
      );
    }
    return request;
  });
  if (input.shared === true) {
    registry.reset();
    registry.ensureNode(connectionAtomRuntime.layer).setInitialValue(observedLayer);
  }
  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      if (input.shared === true) {
        registry.reset();
        registry.ensureNode(connectionAtomRuntime.layer).setInitialValue(nativeLayer);
      } else {
        registry.dispose();
      }
      // Atom disposal interrupts the stream but forks scope closure; join both owned lifetimes.
      yield* Fiber.awaitAll(loads);
      yield* Scope.close(runtimeScope, Exit.void);
      yield* Effect.promise(async () => {
        await Promise.all(pending);
        for (const database of opened) database.close();
        await new Promise<void>((resolve, reject) => {
          const request = indexedDB.deleteDatabase(name);
          request.addEventListener("success", () => resolve());
          request.addEventListener("error", () => reject(request.error));
          request.addEventListener("blocked", () =>
            reject(new Error("Unloaded config fixture still has an owner")),
          );
        });
      });
    }).pipe(Effect.ensuring(Effect.sync(() => spy.mockRestore()))),
  );
  yield* Effect.acquireRelease(
    Effect.sync(() =>
      registry.subscribe(server.configAtom, (value) => {
        // Observe at emission, not when a buffered initial None is consumed later.
        if (cacheRead !== undefined && AsyncResult.isSuccess(value)) {
          Deferred.doneUnsafe(hydrated, Effect.void);
        } else if (AsyncResult.isFailure(value)) {
          Deferred.doneUnsafe(hydrated, Effect.failCause(value.cause).pipe(Effect.orDie));
        }
      }),
    ),
    (unmount) => Effect.sync(unmount),
  );
  return { registry, hydrated: Deferred.await(hydrated) };
});

function Panel({
  fixture,
  draftEnvMode,
}: {
  fixture: ReturnType<typeof setup>;
  /** Renders an unsent draft in this mode instead of a started thread. */
  draftEnvMode?: "local" | "worktree";
}) {
  const noop = () => {};
  const scriptResult = async () => ({ ok: true }) as never;
  return (
    <ChatCanvasContext
      value={{
        container,
        lane: { padding: 48, minChatWidth: 640 },
        layout: resolveChatCanvasLayout({ container, preview: null }),
        previewKey: null,
        registerTimeline: noop,
        measureDetailsCard: noop,
        detailsCardTopInset: 0,
        preferredDetailsCard: placement,
        detailsCardPlacement: placement,
      }}
    >
      <ThreadDetailsPanel
        anchor={fixture.anchor}
        handle={fixture.handle}
        threadId={threadRef.threadId}
        projectId={ProjectId.make("project")}
        composerDraftTarget={threadRef}
        worktreePath={draftEnvMode === undefined ? state.folder : null}
        isServerThread={draftEnvMode === undefined}
        activeProjectName={state.workspaceRoot === SCRATCH_ROOT ? "No project" : "plain"}
        activeProjectScripts={undefined}
        preferredScriptId={null}
        keybindings={[]}
        availableEditors={[]}
        showOpenInPicker={false}
        openInShortcutEnabled={false}
        gitCwd={state.folder}
        workspaceMutationId={null}
        isGitRepo={false}
        offersWorkspaceModes={false}
        onEnvModeChange={noop}
        envMode={draftEnvMode ?? "local"}
        startFromOrigin={false}
        onStartFromOriginChange={noop}
        onComposerFocusRequest={noop}
        onRunProjectScript={noop}
        onAddProjectScript={scriptResult}
        onUpdateProjectScript={scriptResult}
        onDeleteProjectScript={scriptResult}
        usage={{} as never}
      />
    </ChatCanvasContext>
  );
}

it("offers neither Git controls nor PR links in a No project thread", async () => {
  using fixture = setup({
    workspaceRoot: SCRATCH_ROOT,
    folder: `${SCRATCH_ROOT}/thread`,
    pullRequests: [linkedPullRequest],
  });
  await using _screen = await render(<Panel fixture={fixture} />);
  await expect.element(page.getByText("#27513")).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: "Initialize Git" }))
    .not.toBeInTheDocument();
});

it("omits machine and workspace pickers even when a stored draft defaults to a worktree", async () => {
  using fixture = setup({ workspaceRoot: SCRATCH_ROOT, folder: SCRATCH_ROOT });
  await using _screen = await render(<Panel fixture={fixture} draftEnvMode="worktree" />);
  await expect
    .element(page.getByLabelText("Run context: Current checkout"))
    .not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: /Run context/ })).not.toBeInTheDocument();
  await expect.element(page.getByText("Run on")).not.toBeInTheDocument();
  await expect.element(page.getByText("New worktree")).not.toBeInTheDocument();
});

it("omits linked PRs and Git initialization in a plain folder", async () => {
  using fixture = setup({
    workspaceRoot: "/work/plain",
    folder: "/work/plain",
    pullRequests: [linkedPullRequest],
  });
  await using _screen = await render(<Panel fixture={fixture} />);
  await expect.element(page.getByRole("region", { name: "Workspace" })).not.toBeInTheDocument();
  await expect.element(page.getByText("#27513")).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: "Initialize Git" }))
    .not.toBeInTheDocument();
});

it.live("offers no Initialize Git before the server config says where No project lives", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const cached = makeServerConfig();
      // Hydrate a genuinely different shared cache first, then close that entire runtime.
      // Equal atom values need not emit again: fixture readiness observes its native cache load.
      const stale = { ...cached, providers: [] };
      yield* Effect.scoped(
        Effect.gen(function* () {
          const previous = yield* serverConfigFixture({ shared: true, config: stale });
          yield* previous.hydrated;
          expect(sharedRegistry.get(serverConfigAtom)).toEqual(stale);
        }),
      );
      const warm = yield* serverConfigFixture({ shared: true, config: cached });
      yield* warm.hydrated;
      expect(sharedRegistry.get(server.configProjectionAtom)?.source).toBe("cache");
      expect(sharedRegistry.get(serverConfigAtom)).toEqual(cached);
      const unloaded = yield* serverConfigFixture();
      const appAtomRegistry = unloaded.registry;
      yield* unloaded.hydrated;
      expect(appAtomRegistry.get(serverConfigAtom)).toBeNull();
      yield* Effect.promise(async () => {
        using fixture = setup({
          workspaceRoot: SCRATCH_ROOT,
          folder: `${SCRATCH_ROOT}/thread`,
        });
        await using _screen = await render(
          <RegistryContext.Provider value={appAtomRegistry}>
            <Panel fixture={fixture} />
          </RegistryContext.Provider>,
        );
        await expect
          .element(page.getByRole("region", { name: "Workspace" }))
          .not.toBeInTheDocument();
        await expect
          .element(page.getByRole("button", { name: "Initialize Git" }))
          .not.toBeInTheDocument();
        expect(appAtomRegistry.get(serverConfigAtom)).toBeNull();
        expect(sharedRegistry.get(serverConfigAtom)).toEqual(cached);
      });
    }),
  ),
);
