import type { RpcInput, RpcSuccess, RpcFailure } from "@t3tools/client-runtime/single-server/rpc";
import { threadRef } from "@t3tools/client-runtime/single-server/references";
import { deriveThreadStructureRuntime } from "@t3tools/client-runtime/single-server/state/thread-execution";
import {
  DEFAULT_UNIFIED_SETTINGS,
  ORCHESTRATION_V2_WS_METHODS,
  OrchestrationV2DispatchCommandError,
  ProviderDriverKind,
  ProviderInstanceId,
  RunId,
  type ServerProvider,
} from "@t3tools/contracts/single-server";
import { createModelSelection } from "@t3tools/shared/model";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import {
  answerRpc,
  installFakeServer,
  PROJECT_ID,
  threadWithHistory,
} from "../../../test/fakeServer";
import { act, render } from "../../../test/render";
import {
  deriveEffectiveComposerModelState,
  queuedRunEditDraftId,
  useComposerDraftStore,
  type ComposerThreadTarget,
} from "../../composerDraftStore";
import { usePrimarySettings as useServerSettings } from "../../hooks/useSettings";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { readThreadShell, useThreadShell } from "../../state/entities";
import { useServerConfig } from "../../state/server";
import { useServerAccessState } from "../../state/session";
import { makeThreadProjectionFixture } from "../../test-fixtures";
import { ToastProvider } from "../ui/toast";

vi.mock(import("~/lib/runtime"), async (original) => {
  const actual = await original();
  const Layer = await import("effect/Layer");
  const { FetchHttpClient } = await import("effect/http");
  return {
    ...actual,
    layer: Layer.merge(
      actual.layer,
      Layer.succeed(FetchHttpClient.Fetch, (input, init) => globalThis.fetch(input, init)),
    ),
  };
});
vi.mock(import("@t3tools/client-runtime/single-server/session"), async (original) => {
  const [actual, { fakeSessionFactory }, Layer] = await Promise.all([
    original(),
    import("../../../test/fakeServer"),
    import("effect/Layer"),
  ]);
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

import { useComposerSelection } from "./useComposerSelection";

const cursor = ProviderInstanceId.make("cursor");
const stored = createModelSelection(cursor, "claude-opus-5-5", [{ id: "effort", value: "medium" }]);
const providers: ReadonlyArray<ServerProvider> = [
  {
    instanceId: cursor,
    driver: ProviderDriverKind.make("cursor"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: [{ slug: "auto-smart", name: "Auto", isCustom: false, capabilities: {} }],
    slashCommands: [],
    skills: [],
  },
];
const dispatchTag = ORCHESTRATION_V2_WS_METHODS.dispatchCommand;
type ModelCommand = Extract<RpcInput<typeof dispatchTag>, { type: "thread.model-selection.set" }>;

async function setup(name: string, options: { failFirst?: boolean; holdSuccess?: boolean } = {}) {
  await using stack = new AsyncDisposableStack();
  const history = threadWithHistory(name, 1, stored);
  stack.use(installFakeServer([history], { providers }));
  const ref = threadRef(history.id);
  const ownedDrafts = new Set<ComposerThreadTarget>([ref]);
  stack.defer(() => {
    for (const target of ownedDrafts) useComposerDraftStore.getState().clearDraftThread(target);
  });
  const requests: ModelCommand[] = [];
  const first = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();
  const pending = new Set<
    ReturnType<typeof Promise.withResolvers<RpcSuccess<typeof dispatchTag>>>
  >();
  let sequence = 1;
  stack.use(
    answerRpc(dispatchTag, (command) =>
      Effect.suspend(
        (): Effect.Effect<RpcSuccess<typeof dispatchTag>, RpcFailure<typeof dispatchTag>> => {
          if (command.type !== "thread.model-selection.set" || command.threadId !== ref.threadId) {
            throw new Error("Unexpected synthetic composer selection command.");
          }
          requests.push(command);
          if (requests.length === 1) first.resolve();
          if (requests.length === 2) second.resolve();
          if (options.failFirst && requests.length === 1) {
            return Effect.fail(
              new OrchestrationV2DispatchCommandError({
                commandId: command.commandId,
                commandType: command.type,
                message: "offline",
                cause: new Error("offline"),
              }),
            );
          }
          if (options.holdSuccess) {
            const reply = Promise.withResolvers<RpcSuccess<typeof dispatchTag>>();
            pending.add(reply);
            return Effect.promise(() => reply.promise);
          }
          return Effect.succeed({ sequence: ++sequence });
        },
      ),
    ),
  );
  const ownership = stack.move();
  const acknowledge = () => {
    for (const reply of pending) reply.resolve({ sequence: ++sequence });
    pending.clear();
  };
  return {
    ref,
    requests,
    first: first.promise,
    second: second.promise,
    ownDraft: (target: ComposerThreadTarget) => ownedDrafts.add(target),
    thread() {
      const thread = readThreadShell(ref);
      if (thread === null) throw new Error("The actual fixture shell has not loaded.");
      return thread;
    },
    acknowledge,
    async [Symbol.asyncDispose]() {
      acknowledge();
      await ownership.disposeAsync();
    },
  };
}

type Fixture = Awaited<ReturnType<typeof setup>>;
type PickerProps = {
  fixture: Fixture;
  runtime: ReturnType<typeof deriveThreadStructureRuntime>;
  model?: string;
  draftTarget?: ComposerThreadTarget;
};

function Picker(props: PickerProps) {
  const thread = useThreadShell(props.fixture.ref);
  const config = useServerConfig();
  const settings = useServerSettings();
  const access = useServerAccessState();
  const { onProviderModelSelectStable } = useComposerSelection({
    composerDraftTarget: props.draftTarget ?? props.fixture.ref,
    draftThread: null,
    activeThread: thread ?? undefined,
    activeRuntime: props.runtime,
    activeProjectSettings: { settings: { newWorktreesStartFromOrigin: false } },
    settings,
    providerStatuses: config?.providers ?? [],
    lockedProvider: null,
    supportsProviderSwitchingViaHandoff: true,
    multipleModelSelections: null,
    runtimeMode: "full-access",
    isLocalDraftThread: false,
    canOverrideServerThreadEnvMode: false,
    setPendingServerThreadEnvModeEntry: () => {},
    setPendingServerThreadStartFromOriginByThreadId: () => {},
    scheduleComposerFocus: () => {},
  });
  return (
    <>
      <output aria-label="Selection transport">
        {access.data.connected && config !== null && thread !== null ? "ready" : "pending"}
      </output>
      <button
        type="button"
        onClick={() => onProviderModelSelectStable(cursor, props.model ?? stored.model)}
      >
        Pick the model
      </button>
    </>
  );
}

async function renderPicker(props: PickerProps) {
  await using stack = new AsyncDisposableStack();
  const screen = stack.use(
    await render(
      <AppAtomRegistryProvider>
        <ToastProvider>
          <Picker {...props} />
        </ToastProvider>
      </AppAtomRegistryProvider>,
    ),
  );
  await expect
    .element(screen.getByRole("status", { name: "Selection transport" }))
    .toHaveTextContent("ready");
  const ownership = stack.move();
  return { ...screen, [Symbol.asyncDispose]: () => ownership.disposeAsync() };
}

// Synthetic selection intent/typed failure handling, not provider or model execution.
it("keeps a Cursor thread's stored model and options when the user re-picks its unavailable row", async () => {
  await using fixture = await setup("thread-cursor");
  await using _screen = await renderPicker({ fixture, runtime: null });
  const thread = fixture.thread();
  await page.getByRole("button", { name: "Pick the model" }).click();

  const draft = useComposerDraftStore.getState().getComposerDraft(fixture.ref);
  expect(draft?.modelSelectionByProvider[cursor] ?? thread.modelSelection).toEqual(stored);
  expect(fixture.requests).toEqual([]);
});

it("switches back to the thread's stored model while the session runs on another instance", async () => {
  await using fixture = await setup("thread-cursor-handoff", { holdSuccess: true });
  const base = makeThreadProjectionFixture();
  const runtimeHistory = threadWithHistory(fixture.ref.threadId, 1);
  const runtime = deriveThreadStructureRuntime({
    ...base,
    thread: {
      ...base.thread,
      id: fixture.ref.threadId,
      projectId: PROJECT_ID,
      lineage: {
        rootThreadId: fixture.ref.threadId,
        parentThreadId: null,
        relationshipToParent: null,
      },
    },
    runs: runtimeHistory.runs,
    turnItems: runtimeHistory.items,
  });
  expect(runtime?.providerInstanceId).toBe(ProviderInstanceId.make("codex"));
  await using _screen = await renderPicker({ fixture, runtime });
  const thread = fixture.thread();
  await page.getByRole("button", { name: "Pick the model" }).click();
  await fixture.first;

  const draft = useComposerDraftStore.getState().getComposerDraft(fixture.ref);
  expect(draft?.activeProvider).toBe(cursor);
  expect(
    deriveEffectiveComposerModelState({
      draft,
      threadStarted: true,
      providers,
      selectedProvider: ProviderDriverKind.make("cursor"),
      selectedInstanceId: cursor,
      threadModelSelection: thread.modelSelection,
      projectModelSelection: null,
      settings: DEFAULT_UNIFIED_SETTINGS,
    }),
  ).toEqual({ selectedModel: stored.model, modelOptions: { [cursor]: stored.options } });
  expect(fixture.requests).toEqual([
    {
      type: "thread.model-selection.set",
      commandId: expect.any(String),
      threadId: fixture.ref.threadId,
      modelSelection: stored,
    },
  ]);
  await act(() => fixture.acknowledge());
});

it("saves a re-picked model again when its first save failed", async () => {
  await using fixture = await setup("thread-cursor-retry", { failFirst: true });
  await using _screen = await renderPicker({ fixture, runtime: null, model: "auto-smart" });
  const pick = page.getByRole("button", { name: "Pick the model" });
  await pick.click();
  await fixture.first;
  await expect
    .element(page.getByText("Could not apply model selection", { exact: true }))
    .toBeVisible();
  expect(fixture.requests).toHaveLength(1);
  await pick.click();
  await fixture.second;

  const autoSave = expect.objectContaining({
    type: "thread.model-selection.set",
    threadId: fixture.ref.threadId,
    modelSelection: expect.objectContaining({ instanceId: cursor, model: "auto-smart" }),
  });
  expect(fixture.requests).toEqual([autoSave, autoSave]);
  expect(new Set(fixture.requests.map((request) => request.commandId)).size).toBe(2);
});

it("saves a pick of a seeded model the started thread does not show", async () => {
  await using fixture = await setup("thread-cursor-seeded");
  useComposerDraftStore
    .getState()
    .setModelSelection(fixture.ref, createModelSelection(cursor, "auto-smart"));
  await using _screen = await renderPicker({ fixture, runtime: null, model: "auto-smart" });
  await page.getByRole("button", { name: "Pick the model" }).click();
  await fixture.first;

  expect(fixture.requests).toEqual([
    expect.objectContaining({
      type: "thread.model-selection.set",
      threadId: fixture.ref.threadId,
      modelSelection: expect.objectContaining({ instanceId: cursor, model: "auto-smart" }),
    }),
  ]);
});

it("keeps a queued edit's model pick in its own draft", async () => {
  await using fixture = await setup("thread-queued-edit");
  const draftTarget = queuedRunEditDraftId(fixture.ref, RunId.make("queued-run"));
  fixture.ownDraft(draftTarget);
  await using _screen = await renderPicker({
    fixture,
    runtime: null,
    model: "auto-smart",
    draftTarget,
  });
  await page.getByRole("button", { name: "Pick the model" }).click();
  const store = useComposerDraftStore.getState();
  expect(store.getComposerDraft(draftTarget)?.modelSelectionByProvider[cursor]?.model).toBe(
    "auto-smart",
  );
  expect(store.getComposerDraft(fixture.ref)).toBeNull();
  expect(fixture.requests).toEqual([]);
});
