import type {
  DocumentRequest,
  Letter,
  LetterRequest,
  Snapshot,
} from "@paperkite/contracts/documents";
import type {
  AnalysisCommand,
  PostingAnalysis,
  ApplicationSave,
} from "@t3tools/contracts/single-server/applications";
import { readLocalApi } from "~/localApi";
import { createBrowserHistory, createMemoryHistory } from "@tanstack/react-router";
import { ConnectionError } from "@t3tools/client-runtime/single-server/model";
import { projectRef, threadRef } from "@t3tools/client-runtime/single-server/references";
import type { CDPSession } from "vite-plus/test/browser-playwright";
import * as Schema from "effect/Schema";
import {
  ProjectId,
  ComposerContextId,
  CheckpointId,
  CheckpointScopeId,
  CheckpointRef,
  NodeId,
  ProviderThreadId,
  ProviderSessionId,
  ProviderInstanceId,
  ProviderDriverKind,
  OrchestrationDispatchCommandError,
  OrchestrationV2GetThreadProjectionError,
  OrchestrationV2ThreadLaunchError,
  type ThreadContextRecord,
  OrchestrationV2ThreadShell,
  ORCHESTRATION_V2_WS_METHODS,
  RunId,
  ScheduledTaskId,
  ThreadId,
  WS_METHODS,
} from "@t3tools/contracts/single-server";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import {
  compileResolvedKeybindingsConfig,
  mergeWithDefaultKeybindings,
} from "@t3tools/shared/keybindings";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The route loads ChatView lazily, and its first transform (React Compiler over ~4k lines)
// takes 6-11s; importing it here keeps that out of the test's timeout.
import "~/components/ChatView";
import {
  DraftId,
  subscribeDraftThreadPromotion,
  useComposerDraftStore,
} from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import stylesheet from "~/index.css?inline";
import { COMPOSER_CONTEXT_CLIPBOARD_MIME } from "@t3tools/shared/single-server/composerContextClipboard";
import { startWorkspaceFocus } from "~/lib/workspaceFocus";
import { usePromptStashStore } from "~/promptStashStore";
import { selectSelectedRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { serverShell } from "~/state/shell";
import { threadDetails, threadShells } from "~/state/threads";
import {
  PROJECT_ID,
  answerAssetUrls,
  answerRpc,
  assistantItem,
  dispatchedCommands,
  emitThreadEvent,
  hasPendingAssetUrl,
  installFakeServer,
  projectionOf,
  shellOf,
  type FakeThread,
  type RpcHandler,
  rejectPendingCommand,
  threadWithHistory,
  threadWithQuestion,
} from "../../test/fakeServer";
import { isolatedDrafts } from "../../test/isolatedDrafts";
import { act, fakeTimers } from "../../test/render";
import { renderWithNetwork as render } from "../../test/w02NetworkRender";

const decodeThreadShell = Schema.decodeUnknownSync(OrchestrationV2ThreadShell);

async function installStyles(): Promise<Disposable> {
  await page.viewport(1400, 900);
  usePromptStashStore.setState({ entries: [] });
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  return { [Symbol.dispose]: () => style.remove() };
}

const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  ),
  (char) => char.charCodeAt(0),
);

/** Accepts every attachment upload without sending its bytes, until disposed. */
function acceptAttachmentUploads(): Disposable {
  const mint = answerRpc(WS_METHODS.attachmentsCreateUploadUrl, () =>
    Effect.succeed({ attachmentId: "upload-1", relativeUrl: "/upload", expiresAt: 0 }),
  );
  // Sending verifies each ready upload still exists on the server.
  const verify = answerRpc(WS_METHODS.assetsCreateUrl, () =>
    Effect.succeed({ relativeUrl: "/upload-1", expiresAt: 0 }),
  );
  const status = vi.spyOn(XMLHttpRequest.prototype, "status", "get").mockReturnValue(200);
  const send = vi.spyOn(XMLHttpRequest.prototype, "send").mockImplementation(function (
    this: XMLHttpRequest,
  ) {
    queueMicrotask(() => this.dispatchEvent(new ProgressEvent("load")));
  });
  return {
    [Symbol.dispose]: () => {
      send.mockRestore();
      status.mockRestore();
      mint[Symbol.dispose]();
      verify[Symbol.dispose]();
    },
  };
}

// One input event, where typing a key at a time takes seconds on a loaded CI runner.
const browserCdp = (): CDPSession => cdp();
const insertText = (text: string) => browserCdp().send("Input.insertText", { text });

/** Holds a genuine launch request until released, then supplies its declared outcome. */
type Launch = RpcHandler<typeof ORCHESTRATION_V2_WS_METHODS.launchThread>;
function holdLaunch(end: Launch) {
  const held = Promise.withResolvers<void>();
  const calls: Array<Parameters<Launch>[0]> = [];
  const answer = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, (input) => {
    calls.push(input);
    return Effect.promise(() => held.promise).pipe(Effect.andThen(end(input)));
  });
  return {
    calls,
    release: () => held.resolve(),
    [Symbol.dispose]: () => {
      held.resolve();
      answer[Symbol.dispose]();
    },
  };
}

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

// The product connection, authorization and state machinery stay real above this session boundary.
vi.mock(import("@t3tools/client-runtime/single-server/session"), async (original) => {
  const [actual, { fakeSessionFactory }, Layer] = await Promise.all([
    original(),
    import("../../test/fakeServer"),
    import("effect/Layer"),
  ]);
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

// Null runs the real compression; a test sets it to hold an image in preparation.
const compression = vi.hoisted(() => ({ gate: null as Promise<void> | null }));
vi.mock(import("~/lib/imageCompression"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    prepareImageForAttachment: async (...args) => {
      await compression.gate;
      return actual.prepareImageForAttachment(...args);
    },
  };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

it("disabled issue integration does not expose inactive or grouped issue actions", async () => {
  const first = threadWithHistory("issue-first", 1);
  const linked = threadWithHistory("issue-linked", 1);
  const grouped = threadWithHistory("issue-grouped", 1);
  const issue = {
    projectId: PROJECT_ID,
    tracker: "linear",
    host: "linear.app",
    scope: "WEB",
    key: "WEB-123",
    displayKey: "WEB-123",
    title: "Add keyboard support",
    url: "https://linear.app/example/issue/WEB-123/add-keyboard-support",
    source: "manual",
    linkedAt: "2026-01-01T00:00:00.000Z",
  };
  const completed = { ...issue, key: "WEB-124", displayKey: "WEB-124", title: "Keep tabs visible" };
  using _style = await installStyles();
  const linkedShell = decodeThreadShell({
    ...shellOf(linked),
    issues: [issue],
  });
  const groupedShell = decodeThreadShell({
    ...shellOf(grouped),
    issues: [completed, issue],
  });
  await using server = installFakeServer([
    first,
    { ...linked, issues: linkedShell.issues },
    { ...grouped, issues: groupedShell.issues },
  ]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  await page.viewport(1400, 900);
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${first.id}`] }));
  await router.load();
  // AppRoot supplies its own router.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText("Answer 0 for issue-first.")).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: `Issue ${issue.displayKey}: ${issue.title}, Open` }))
    .not.toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: "2 linked issues" }))
    .not.toBeInTheDocument();
  await router.navigate({ to: "/threads/$threadId", params: { threadId: linked.id } });
  await expect.element(page.getByText("Answer 0 for issue-linked.")).toBeVisible();
  await expect.element(page.getByRole("region", { name: "Linked issues" })).not.toBeInTheDocument();
  expect(server.unansweredRequests.filter((method) => method.startsWith("issues."))).toEqual([]);
});

it("a thread context stashed in a draft restores only into the explicitly chosen thread", async () => {
  const other = threadWithHistory("thread-stash-restore", 1);
  const asking = threadWithQuestion("thread-stash-question", "Which file should change?");
  using _style = await installStyles();
  await using _server = installFakeServer([other, asking]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-stash-context");
  const context = {
    version: 1,
    kind: "thread",
    contextId: ComposerContextId.make("thread-stash-reference"),
    label: other.title,
    title: other.title,
    threadId: other.id,
  } satisfies ThreadContextRecord;
  const drafts = useComposerDraftStore.getState();
  drafts.setProjectDraftThreadId(projectRef(PROJECT_ID), draftId, {
    threadId: ThreadId.make("thread-stash-context"),
  });
  drafts.setPrompt(draftId, "Review ");
  drafts.addThreadContexts(draftId, [context]);
  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  // AppRoot supplies its own router.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const editor = page.getByTestId("composer-editor");
  const pressStashShortcut = async () => {
    await userEvent.click(editor);
    await userEvent.keyboard("{ControlOrMeta>}s{/ControlOrMeta}");
  };
  await vi.waitFor(() => expect(editor.element().textContent).toContain("Review"));
  await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();
  await pressStashShortcut();
  await vi.waitFor(() => expect(usePromptStashStore.getState().entries).toHaveLength(1));
  await router.navigate({ to: "/threads/$threadId", params: { threadId: asking.id } });
  await expect.element(page.getByText("Which file should change?")).toBeVisible();
  expect(usePromptStashStore.getState().entries).toHaveLength(1);
  expect(
    useComposerDraftStore.getState().getComposerDraft(threadRef(asking.id))?.threadContexts ?? [],
  ).toEqual([]);
  await router.navigate({ to: "/threads/$threadId", params: { threadId: other.id } });
  await expect.element(page.getByText("Answer 0 for thread-stash-restore.")).toBeVisible();
  await pressStashShortcut();
  await vi.waitFor(() => expect(editor.element().textContent).toContain("Review"));
  expect(
    useComposerDraftStore.getState().getComposerDraft(threadRef(other.id))?.threadContexts,
  ).toEqual([context]);
  expect(useComposerDraftStore.getState().getComposerDraft(draftId)?.threadContexts ?? []).toEqual(
    [],
  );
  const before = useComposerDraftStore.getState().getComposerDraft(threadRef(other.id));
  const clipboardData = new DataTransfer();
  clipboardData.setData(
    COMPOSER_CONTEXT_CLIPBOARD_MIME,
    JSON.stringify({
      version: 2,
      source: {},
      records: [
        {
          version: 1,
          kind: "environment",
          contextId: "environment-build",
          label: "Build box",
          environmentId: "retired-machine",
        },
      ],
    }),
  );
  editor
    .element()
    .dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  expect(useComposerDraftStore.getState().getComposerDraft(threadRef(other.id))).toEqual(before);
});

it("a question and navigation during file validation leave the stash for an explicit restore", async () => {
  const thread = threadWithHistory("thread-stash-late-question", 1);
  const asking = threadWithQuestion("thread-stash-late-question", "Which file should change?");
  const other = threadWithHistory("thread-stash-other", 1);
  const [request] = asking.runtimeRequests ?? [];
  const question = asking.items.at(-1);
  if (!request || !question) throw new Error("Question fixture is incomplete");
  using _style = await installStyles();
  await using _server = installFakeServer([thread, other]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  useComposerDraftStore.getState().setPrompt(threadRef(other.id), "Next draft");
  usePromptStashStore.getState().stashEntry({
    id: "stash-late-question",
    createdAt: "2026-01-01T00:00:00.000Z",
    prompt: "Review notes",
    attachments: [],
    files: [
      {
        id: "file-notes",
        name: "notes.txt",
        mimeType: "text/plain",
        sizeBytes: 5,
        attachmentId: "attachment-notes",
      },
    ],
    droppedImageNames: [],
    records: [],
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${thread.id}`] }));
  await router.load();
  // AppRoot supplies its own router.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText("Answer 0 for thread-stash-late-question.")).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: /^Stashed prompts/ }));
  await userEvent.click(page.getByRole("button", { name: /^Restore stashed prompt/ }));
  await vi.waitFor(() => expect(hasPendingAssetUrl()).toBe(true));
  await emitThreadEvent(thread.id, { type: "turn-item.updated", payload: question });
  await emitThreadEvent(thread.id, { type: "runtime-request.updated", payload: request });
  await expect.element(page.getByText("Which file should change?")).toBeVisible();
  await router.navigate({ to: "/threads/$threadId", params: { threadId: other.id } });
  const editor = page.getByTestId("composer-editor");
  await expect.element(editor).toHaveTextContent("Next draft");
  await act(() => answerAssetUrls());
  await userEvent.click(page.getByRole("button", { name: /^Stashed prompts/ }));
  await userEvent.click(page.getByRole("button", { name: /^Restore stashed prompt/ }));
  await vi.waitFor(() => expect(hasPendingAssetUrl()).toBe(true));
  await act(() => answerAssetUrls());
  await vi.waitFor(() => expect(editor.element().textContent).toContain("Review notes"));
  expect(editor.element().textContent).toContain("Next draft");
  expect(usePromptStashStore.getState().entries).toEqual([]);
  expect(
    useComposerDraftStore.getState().getComposerDraft(threadRef(thread.id))?.prompt ?? "",
  ).toBe("");
  expect(
    useComposerDraftStore.getState().getComposerDraft(threadRef(other.id))?.files,
  ).toMatchObject([{ name: "notes.txt", uploadedAttachmentId: "attachment-notes" }]);
});

it("a new draft does not load its reserved thread before the server lists it", async () => {
  using _style = await installStyles();
  await using _server = installFakeServer([]);
  using fetchSpy = vi.spyOn(globalThis, "fetch");
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-27443");
  const threadId = ThreadId.make("thread-27443");
  useComposerDraftStore
    .getState()
    .setProjectDraftThreadId(projectRef(PROJECT_ID), draftId, { threadId });

  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();
  // The shell snapshot has arrived once the sidebar lists the project, so the connection is up.
  await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();

  const threadRequests = fetchSpy.mock.calls
    .map(([input]) => String(input instanceof Request ? input.url : input))
    .filter((url) => url.includes(`/api/orchestration/threads/${threadId}/`));
  // A 404 here marks the thread deleted, and the view never loads it once the send creates it.
  expect(threadRequests).toEqual([]);
});

it("a failed image-only first send of a new thread keeps the new draft", async () => {
  using _style = await installStyles();
  await using _server = installFakeServer([]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-image-only-interrupted");
  useComposerDraftStore.getState().setProjectDraftThreadId(projectRef(PROJECT_ID), draftId, {
    threadId: ThreadId.make("thread-image-only-interrupted"),
  });
  // A refusal fails at once; an interrupted launch would wait for a reconnect and be resent.
  using launch = holdLaunch((input) =>
    Effect.fail(
      new OrchestrationV2ThreadLaunchError({
        commandId: input.commandId,
        projectId: input.projectId,
        message: "Launch refused.",
      }),
    ),
  );
  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  using _uploads = acceptAttachmentUploads();
  const editor = page.getByTestId("composer-editor");
  await expect.element(editor).toBeVisible();
  // The send needs the project, which arrives with the shell snapshot.
  await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();

  await userEvent.click(editor);
  const clipboardData = new DataTransfer();
  clipboardData.items.add(new File([PNG], "shot.png", { type: "image/png" }));
  editor
    .element()
    .dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  await expect.element(page.getByRole("img", { name: "shot.png" })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(launch.calls).toHaveLength(1));
  await userEvent.keyboard("next draft");
  await expect.element(editor).toHaveTextContent("next draft");
  launch.release();

  await expect.element(page.getByText("Message not sent")).toBeVisible();
  await expect.element(editor).toHaveTextContent("next draft");
  // With no text there is nothing to copy.
  expect(page.getByText("Copy message", { exact: true }).query()).toBeNull();
  const restore = page.getByRole("button", { name: "Restore prompt" });
  await restore.click();
  await expect.element(editor).toHaveTextContent("next draft");
  await expect.element(page.getByRole("img", { name: "shot.png" })).not.toBeInTheDocument();

  await userEvent.click(editor);
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}{Backspace}");
  await restore.click();
  await expect.element(page.getByRole("img", { name: "shot.png" })).toBeVisible();
  await expect.element(restore).not.toBeInTheDocument();
  expect(launch.calls).toHaveLength(1);
});

it.each(["new", "existing"] as const)(
  "Enter while an image compresses shows a cancellable banner, cancels on edit or Esc, and still sends after leaving a %s thread",
  async (kind) => {
    const thread = threadWithHistory(`upload-wait-${kind}`, 1);
    const other = threadWithHistory(`upload-wait-other-${kind}`, 1);
    using _style = await installStyles();
    await using _server = installFakeServer(kind === "existing" ? [thread, other] : [other], {
      acceptCommands: true,
    });
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    const draftId = DraftId.make(`draft-upload-wait-${kind}`);
    if (kind === "new") {
      useComposerDraftStore.getState().setProjectDraftThreadId(projectRef(PROJECT_ID), draftId, {
        threadId: thread.id,
      });
    }
    using launch = holdLaunch(() => Effect.interrupt);
    const router = getRouter(
      createMemoryHistory({
        initialEntries: [kind === "new" ? `/draft/${draftId}` : `/threads/${thread.id}`],
      }),
    );
    await router.load();
    await using _app = await render(<AppRoot router={router} />, {
      // AppRoot brings its own router.
      router: false,
    });
    const compressed = Promise.withResolvers<void>();
    compression.gate = compressed.promise;
    using _compression = { [Symbol.dispose]: () => (compression.gate = null) };
    using _uploads = acceptAttachmentUploads();
    const editor = page.getByTestId("composer-editor");
    await expect.element(editor).toBeVisible();
    await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();

    await userEvent.click(editor);
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([PNG], "shot.png", { type: "image/png" }));
    editor
      .element()
      .dispatchEvent(
        new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
      );

    // Enter arms the send and shows the banner plus a disabled spinner button.
    await userEvent.keyboard("check image{Enter}");
    await expect.element(page.getByText("Sending once image is ready")).toBeVisible();
    const waitingButton = page.getByRole("button", { name: "Sending when ready", exact: true });
    await expect.element(waitingButton).toBeDisabled();
    await expect.element(waitingButton).toHaveAttribute("aria-busy", "true");

    // Typing disarms the queued send and keeps the edit.
    await userEvent.keyboard(" now");
    await expect.element(page.getByText("Sending once image is ready")).not.toBeInTheDocument();
    await expect.element(editor).toHaveTextContent("check image now");

    // Enter arms again; Esc cancels cleanly.
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText("Sending once image is ready")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByText("Sending once image is ready")).not.toBeInTheDocument();

    // Enter arms again; leaving the thread still sends once the image is ready.
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText("Sending once image is ready")).toBeVisible();
    await router.navigate({ to: `/threads/${other.id}` });
    await expect.element(page.getByText(`Answer 0 for upload-wait-other-${kind}.`)).toBeVisible();

    compressed.resolve();
    await vi.waitFor(() => {
      if (kind === "new") {
        expect(launch.calls).toHaveLength(1);
      } else {
        expect(dispatchedCommands()).toContainEqual(
          expect.objectContaining({
            type: "message.dispatch",
            threadId: thread.id,
            attachments: [expect.objectContaining({ type: "image", id: "upload-1" })],
          }),
        );
      }
    });
    launch.release();
  },
);

it("a file picked after the phone composer collapses still attaches", async () => {
  const thread = threadWithHistory("thread-40993", 1);
  using _style = await installStyles();
  await using _server = installFakeServer([thread]);
  await page.viewport(390, 844);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${thread.id}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  using _uploads = acceptAttachmentUploads();
  const editor = page.getByTestId("composer-editor");
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Expand composer", exact: true }));
  await expect.element(editor).toBeVisible();
  await userEvent.click(editor);
  await expect.element(page.getByRole("button", { name: "Attach files" })).toBeVisible();
  const input = editor
    .element()
    .closest("form[data-chat-composer-form]")
    ?.querySelector<HTMLInputElement>('input[type="file"]');
  expect(input).not.toBeNull();

  // Opening the native picker blurs the editor, which collapses the phone composer.
  (editor.element() as HTMLElement).blur();
  await expect.element(page.getByRole("button", { name: "Attach files" })).not.toBeInTheDocument();
  expect(input!.isConnected).toBe(true);
  const files = new DataTransfer();
  files.items.add(new File([PNG], "picked.png", { type: "image/png" }));
  input!.files = files.files;
  input!.dispatchEvent(new Event("change", { bubbles: true }));

  await expect
    .element(page.getByRole("button", { name: "Preview picked.png", exact: true }))
    .toBeVisible();
  expect(
    useComposerDraftStore.getState().getComposerDraft(threadRef(thread.id))?.images,
  ).toMatchObject([{ name: "picked.png" }]);
});

it("opens the thread actions menu for an older settled thread the shell leaves out", async () => {
  const thread = { ...threadWithHistory("older-settled", 1), olderSettled: true as const };
  using _style = await installStyles();
  await using _server = installFakeServer([thread]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });

  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${thread.id}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByText("older-settled: question 0")).toBeVisible();

  await page.getByRole("button", { name: `Thread actions for ${thread.title}` }).click();
  // Without a bound the poll runs to the test deadline and reports a bare timeout.
  await expect
    .element(page.getByRole("menuitem", { name: "Rename thread" }), { timeout: 5_000 })
    .toBeVisible();
});

it("keeps each thread's selected file across navigation and Settings without Git controls", async () => {
  const a = threadWithHistory("file-selection-a", 1);
  const b = threadWithHistory("file-selection-b", 1);
  using _style = await installStyles();
  await using server = installFakeServer([a, b]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const aRef = threadRef(a.id);
  const bRef = threadRef(b.id);
  useRightPanelStore.getState().openFile(aRef, "src/a.ts");
  useRightPanelStore.getState().openFile(bRef, "docs/b.md");
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${a.id}`] }));
  await router.load();
  // AppRoot supplies its own router.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText(`Answer 0 for ${a.id}.`)).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Changes", exact: true }))
    .not.toBeInTheDocument();
  const selected = (ref: Parameters<typeof selectSelectedRightPanelSurface>[1]) =>
    selectSelectedRightPanelSurface(useRightPanelStore.getState().byThreadKey, ref);
  expect(selected(aRef)).toMatchObject({ kind: "file", relativePath: "src/a.ts" });
  await act(() => router.navigate({ to: "/threads/$threadId", params: { threadId: b.id } }));
  await expect.element(page.getByText(`Answer 0 for ${b.id}.`)).toBeVisible();
  expect(selected(bRef)).toMatchObject({ kind: "file", relativePath: "docs/b.md" });
  await act(() => router.navigate({ to: "/threads/$threadId", params: { threadId: a.id } }));
  await expect.element(page.getByText(`Answer 0 for ${a.id}.`)).toBeVisible();
  expect(selected(aRef)).toMatchObject({ kind: "file", relativePath: "src/a.ts" });
  await act(() => useRightPanelStore.getState().openFile(aRef, "src/after.ts"));
  await act(() => router.navigate({ to: "/settings/general" }));
  await expect
    .element(page.getByRole("heading", { name: "Time format", exact: true }))
    .toBeVisible();
  await act(() => router.navigate({ to: "/threads/$threadId", params: { threadId: a.id } }));
  await expect.element(page.getByText(`Answer 0 for ${a.id}.`)).toBeVisible();
  expect(selected(aRef)).toMatchObject({ kind: "file", relativePath: "src/after.ts" });
  expect(selected(bRef)).toMatchObject({ kind: "file", relativePath: "docs/b.md" });
  expect(
    server.unansweredRequests.filter(
      (method) => method.startsWith("git.") || method.startsWith("vcs."),
    ),
  ).toEqual([]);
});

it("a stashed prompt ending in a file chip restores with the chip", async () => {
  using _style = await installStyles();
  await using _server = installFakeServer([]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-28338");
  const drafts = useComposerDraftStore.getState();
  drafts.setProjectDraftThreadId(projectRef(PROJECT_ID), draftId, {
    threadId: ThreadId.make("thread-28338"),
  });
  drafts.setPrompt(draftId, "Check [package.json](package.json) ");
  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const chip = page.getByRole("button", { name: "Preview package.json" });
  await expect.element(chip).toBeVisible();
  // The stash shortcut is a no-op until the shell snapshot lists the project.
  await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();

  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.keyboard("{ControlOrMeta>}s{/ControlOrMeta}");
  await expect.element(chip).not.toBeInTheDocument();
  await vi.waitFor(() => expect(usePromptStashStore.getState().entries).toHaveLength(1));
  await expect.element(page.getByRole("button", { name: /^Stashed prompts/ })).toBeVisible();
  await userEvent.keyboard("{ControlOrMeta>}s{/ControlOrMeta}");

  await vi.waitFor(() => expect(editor.element().textContent).toContain("Check"));
  expect(editor.element().textContent).not.toContain("[package.json](package.json)");
  await expect.element(chip).toBeVisible();
});

it("a rejected send leaves the timeline when a new draft was typed meanwhile", async () => {
  const thread = threadWithHistory("rejected-send", 1);
  using _style = await installStyles();
  await using _server = installFakeServer([thread], {
    acceptCommands: true,
    holdCommand: (command) => command.type === "message.dispatch",
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${thread.id}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();

  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.keyboard("Failed prompt{Enter}");
  await vi.waitFor(() =>
    expect(dispatchedCommands().map((command) => command.type)).toContain("message.dispatch"),
  );
  await expect.element(page.getByText("Failed prompt")).toBeVisible();
  await userEvent.keyboard("Next draft");

  await rejectPendingCommand("Attachment 'sample.png' cannot be sent.");

  await expect.element(page.getByText("Attachment 'sample.png' cannot be sent.")).toBeVisible();
  await expect.element(page.getByText("Failed prompt")).not.toBeInTheDocument();
  expect(editor.element().textContent).toContain("Next draft");
});

it.each(["click", "shortcut", "stopping", "live stop", "stop rejected"] as const)(
  "promotes the queued message only before Stop (%s)",
  async (action) => {
    using _drafts = isolatedDrafts();
    const history = threadWithHistory("queue-stop", 2);
    const active = { ...history.runs[0]!, status: "starting" as const, completedAt: null };
    const queued = { ...history.runs[1]!, status: "queued" as const, completedAt: null };
    const stop = {
      ...assistantItem(history.id, active.id, "stop", 1, ""),
      type: "run_interrupt_request" as const,
      message: "Stopping",
    };
    const thread = {
      ...history,
      runs: [active, queued],
      items: action === "stopping" ? [history.items[0]!, stop] : [history.items[0]!],
    };
    using _style = await installStyles();
    await using server = installFakeServer([thread], {
      acceptCommands: true,
      holdCommand: (command) => command.type === "thread.stop" || command.type === "run.interrupt",
    });
    using _projection = answerRpc(ORCHESTRATION_V2_WS_METHODS.getThreadProjection, () =>
      Effect.succeed(projectionOf(thread)),
    );
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${thread.id}`] }));
    await router.load();
    await using _app = await render(<AppRoot router={router} />, {
      // AppRoot brings its own router.
      router: false,
    });
    const editor = page.getByTestId("composer-editor");
    const sendNow = page.getByRole("button", { name: "Send now", exact: true });
    await expect.element(page.getByText("Queued message", { exact: true })).toBeVisible();
    if (action === "live stop") {
      const status = threadDetails.runStopAtom(threadRef(thread.id));
      await expect.element(sendNow).toBeEnabled();
      expect(appAtomRegistry.get(status)).toBeNull();
      await act(() => emitThreadEvent(thread.id, { type: "turn-item.updated", payload: stop }));
      await vi.waitFor(() =>
        expect(appAtomRegistry.get(status)).toMatchObject({ state: "stopping", runId: active.id }),
      );
      await expect.element(sendNow).not.toBeInTheDocument();
    }
    if (action === "stop rejected") {
      await userEvent.click(page.getByRole("button", { name: "Stop generation" }));
      await vi.waitFor(() => expect(server.pendingCommands).toHaveLength(1));
      await rejectPendingCommand("Stop refused");
      await expect.element(page.getByText("Stop refused")).toBeVisible();
    }
    if (action === "click" || action === "stop rejected") {
      await userEvent.click(sendNow);
    } else {
      await userEvent.click(editor);
      await userEvent.keyboard("Keep draft{ControlOrMeta>}{Shift>}{Enter}{/Shift}{/ControlOrMeta}");
    }
    const promotions = () =>
      dispatchedCommands().filter((command) => command.type === "queued-message.promote-to-steer");
    if (action === "stopping" || action === "live stop") {
      await expect.element(sendNow).not.toBeInTheDocument();
      await userEvent.keyboard(" intact{Enter}");
      const dispatch = () =>
        dispatchedCommands().find((command) => command.type === "message.dispatch");
      await vi.waitFor(() => expect(dispatch()).toBeDefined());
      expect(promotions()).toHaveLength(0);
      expect(dispatch()).toMatchObject({
        text: "Keep draft intact",
        dispatchMode: { type: "queue_after_active" },
      });
      return;
    }
    await vi.waitFor(() =>
      expect(promotions()).toEqual([
        expect.objectContaining({ queuedRunId: queued.id, targetRunId: active.id }),
      ]),
    );
  },
);

it("Enter on an empty prompt resumes an interrupted thread", async () => {
  const history = threadWithHistory("interrupted", 1);
  const interruptedRun = { ...history.runs[0]!, status: "interrupted" as const };
  const thread = { ...history, runs: [interruptedRun] };
  using _style = await installStyles();
  await using server = installFakeServer([thread], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${thread.id}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByRole("button", { name: "Resume thread" })).toBeVisible();

  await userEvent.click(page.getByTestId("composer-editor"));
  await userEvent.keyboard("{Enter}");

  await vi.waitFor(() =>
    expect(dispatchedCommands()).toContainEqual(
      expect.objectContaining({ manualContinuationOfRunId: interruptedRun.id }),
    ),
  );
  expect(server.targets).toEqual([expect.objectContaining({ httpUrl: window.location.origin })]);
  expect(server.httpRequests).toContain("/.well-known/t3/environment");
  expect(server.httpRequests).not.toContain("/api/auth/session");
  expect(server.configSubscribers.size).toBeGreaterThan(0);
  expect(server.threadSubscribers.get(thread.id)?.size).toBeGreaterThan(0);
  await _app.unmount();
  await server[Symbol.asyncDispose]();
  expect(server.closed.size).toBe(0);
  expect(server.configSubscribers.size).toBe(0);
  expect(server.shellSubscribers.size).toBe(0);
  expect([...server.threadSubscribers.values()].flatMap((queues) => [...queues])).toEqual([]);
  expect(globalThis.fetch).toBe(server.originalFetch);
});

it("opening a thread or returning to the window on a touch tablet does not focus the composer", async () => {
  const realMatchMedia = window.matchMedia.bind(window);
  using _touch = vi
    .spyOn(window, "matchMedia")
    .mockImplementation((query) => realMatchMedia(query === "(pointer: coarse)" ? "all" : query));
  const first = threadWithHistory("thread-29469-a", 1);
  const second = threadWithHistory("thread-29469-b", 1);
  using _style = await installStyles();
  await using _server = installFakeServer([first, second]);
  // iPad Pro 11 in landscape: the desktop layout, above max-sm.
  await page.viewport(1194, 834);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${first.id}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const composer = page.getByTestId("composer-editor");
  await expect.element(page.getByText(`Answer 0 for ${first.id}.`)).toBeVisible();

  // Fake frames hold the next thread entry's focus frame until the test advances it.
  using _timers = fakeTimers();
  await act(() =>
    router.navigate({
      to: "/threads/$threadId",
      params: { threadId: second.id },
    }),
  );
  await expect.element(page.getByText(`Answer 0 for ${second.id}.`)).toBeVisible();
  vi.advanceTimersToNextFrame();
  // Focusing the editor raises the on-screen keyboard, which shrinks the page on iPadOS.
  expect(document.activeElement).not.toBe(composer.element());

  // ChatView waits two frames after window focus before refocusing the composer.
  window.dispatchEvent(new FocusEvent("focus"));
  vi.advanceTimersToNextFrame();
  vi.advanceTimersToNextFrame();
  expect(document.activeElement).not.toBe(composer.element());
});

it("a mounted thread view lets go of the thread structures it has replaced", async () => {
  // Items are shared with the fixture, so a reopen's snapshot also carries the earlier updates.
  const history = threadWithHistory("updated", 3);
  const items = [...history.items];
  const updated = { ...history, items };
  const other = threadWithHistory("other", 3);
  using _style = await installStyles();
  await using _server = installFakeServer([updated, other]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const open = async (threadId: ThreadId, text: string) => {
    await act(() =>
      router.navigate({
        to: "/threads/$threadId",
        params: { threadId },
      }),
    );
    await expect.element(page.getByText(text).first()).toBeVisible();
  };
  const structureAtom = threadDetails.quietThreadAtom(threadRef(updated.id));

  // Each round, a new answer arrives while the thread is shown, then the user switches away.
  const shown: Array<WeakRef<object>> = [];
  await open(other.id, "Answer 2 for other.");
  for (let round = 0; round < 6; round++) {
    await open(updated.id, round === 0 ? "Answer 2 for updated." : `Update ${round - 1}.`);
    const update = assistantItem(
      updated.id,
      RunId.make("updated-run-2"),
      `updated-update-${round}`,
      6 + round,
      `Update ${round}.`,
    );
    items.push(update);
    await act(() => emitThreadEvent(updated.id, { type: "turn-item.updated", payload: update }));
    await expect.element(page.getByText(`Update ${round}.`)).toBeVisible();
    shown.push(new WeakRef(appAtomRegistry.get(structureAtom)!.projection));
    await open(other.id, "Answer 2 for other.");
  }
  await browserCdp().send("HeapProfiler.collectGarbage");

  // The thread keeps its latest structure, and the timeline may remember the one before it.
  const kept = shown.slice(0, -2).flatMap((structure, round) => (structure.deref() ? [round] : []));

  expect(kept).toEqual([]);
});

it("a shortcut conditioned on rightPanelOpen sees the thread's open right panel", async () => {
  await page.viewport(1280, 800);
  const thread = threadWithHistory("thread-panel-shortcut", 1);
  using _style = await installStyles();
  await using _server = installFakeServer([thread], {
    keybindings: mergeWithDefaultKeybindings(
      compileResolvedKeybindingsConfig([
        { key: "ctrl+t", command: "rightPanel.new", when: "rightPanelOpen && !terminalFocus" },
        { key: "ctrl+t", command: "rightPanel.toggle", when: "!rightPanelOpen" },
      ]),
    ),
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${thread.id}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const composer = page.getByTestId("composer-editor");
  const toggle = page.getByRole("button", { name: "Toggle right panel", exact: true });
  await expect.element(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await page.getByRole("button", { name: /^Files/ }).click();
  await composer.click();
  await userEvent.keyboard("{Control>}t{/Control}");
  await expect.element(page.getByRole("menuitem", { name: /Files/ })).toBeVisible();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");
});

it("selecting a side-chat tab focuses that side chat's composer", async () => {
  const parent = threadWithHistory("focus-parent", 1);
  // The shell loaded by the file's first test stays; a family read serves side chats added later.
  const sideChat = (name: string) => ({
    ...threadWithHistory(name, 1),
    sideChatOf: parent.id,
    olderSettled: true as const,
  });
  const side = sideChat("focus-side");
  const otherSide = sideChat("focus-other-side");
  await page.viewport(1400, 900);
  using _style = await installStyles();
  await using _server = installFakeServer([parent, side, otherSide]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const parentRef = threadRef(parent.id);
  useRightPanelStore.getState().openThread(parentRef, otherSide.id);
  useRightPanelStore.getState().openThread(parentRef, side.id);
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${parent.id}`] }));
  await router.load();
  await using screen = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  using _focus = { [Symbol.dispose]: startWorkspaceFocus(router) };
  const mainEditor = screen.getByRole("textbox", { name: `Message ${parent.title}`, exact: true });
  const sideEditor = screen.getByRole("textbox", { name: `Message ${side.title}`, exact: true });
  await expect.element(sideEditor).toBeVisible();
  const pane = page.getByTestId("side-thread-pane");
  await expect.element(pane.getByRole("button", { name: "Delete side chat" })).toBeVisible();
  await expect.element(pane.getByRole("button", { name: "Close side chat" })).toBeVisible();
  await expect.element(pane.getByRole("button", { name: "Add to chat" })).not.toBeInTheDocument();
  await userEvent.click(mainEditor);
  await userEvent.keyboard("main draft");

  await userEvent.click(screen.getByRole("button", { name: otherSide.title, exact: true }));
  const otherEditor = screen.getByRole("textbox", {
    name: `Message ${otherSide.title}`,
    exact: true,
  });
  await expect.element(otherEditor).toHaveFocus();
  await userEvent.keyboard("other draft");
  await expect.element(otherEditor).toHaveTextContent("other draft");

  await userEvent.click(screen.getByRole("button", { name: side.title, exact: true }));
  await expect.element(sideEditor).toHaveFocus();
  await expect.element(mainEditor).toHaveTextContent("main draft");
});

it("a subagent tab shows its read-only bar under no header of its own", async () => {
  const parent = threadWithHistory("subagent-parent", 1);
  const subagent = {
    ...threadWithHistory("subagent-child", 1),
    providerSubagentOf: parent.id,
    olderSettled: true as const,
  };
  await page.viewport(1400, 900);
  using _style = await installStyles();
  await using _server = installFakeServer([parent, subagent]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const parentRef = threadRef(parent.id);
  useRightPanelStore.getState().openThread(parentRef, subagent.id);
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${parent.id}`] }));
  await router.load();
  await using screen = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  const pane = screen.getByTestId("side-thread-pane");
  // No header of its own: the tab names it, and only a side chat has actions to put in one.
  await expect.element(pane.getByRole("heading", { name: subagent.title })).not.toBeInTheDocument();
  await expect.element(pane.getByText("Runs on its own")).toBeVisible();
  await expect.element(pane.getByRole("button", { name: "Add to chat" })).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("textbox", { name: `Message ${subagent.title}`, exact: true }))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("textbox", { name: `Message ${parent.title}`, exact: true }))
    .toBeVisible();
});

it("/side sends the draft's attachments and context, and keeps them when it does not start", async () => {
  await page.viewport(1400, 900);
  const thread = threadWithHistory("side-attachments", 1);
  let holdFork = false;
  using _style = await installStyles();
  await using _server = installFakeServer([thread], {
    acceptCommands: true,
    holdCommand: (command) => holdFork && command.type === "thread.fork",
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${thread.id}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  using _uploads = acceptAttachmentUploads();
  await expect.element(page.getByText(`Answer 0 for ${thread.id}.`)).toBeVisible();

  const editor = page.getByRole("textbox", { name: `Message ${thread.title}`, exact: true });
  const image = page.getByRole("img", { name: "shot.png" });
  const sendImageToSideChat = async () => {
    await userEvent.click(editor);
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([PNG], "shot.png", { type: "image/png" }));
    editor
      .element()
      .dispatchEvent(
        new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
      );
    await expect.element(image).toBeVisible();
    await insertText("/side what is this?");
    await userEvent.keyboard("{Enter}");
    await expect.element(image).not.toBeInTheDocument();
  };
  // The tab opens once the start finished; until then `/side` refuses another side chat.
  const sideChatTabs = page.getByRole("button", { name: "Side chat", exact: true });
  const sentMessage = async (fields: Record<string, unknown>, openTabs: number) => {
    await vi.waitFor(() =>
      expect(dispatchedCommands()).toContainEqual(
        expect.objectContaining({ type: "message.dispatch", ...fields }),
      ),
    );
    await expect.element(sideChatTabs).toHaveLength(openTabs);
  };

  await sendImageToSideChat();
  await sentMessage(
    {
      text: "what is this?",
      attachments: [expect.objectContaining({ type: "image", id: "upload-1" })],
      context: {
        version: 1,
        records: [expect.objectContaining({ kind: "image", attachmentId: "upload-1" })],
      },
    },
    1,
  );

  // A reply alone is enough to send.
  await page.getByRole("button", { name: "Reply to this response" }).first().click();
  await userEvent.click(editor);
  await insertText("/side ");
  await userEvent.keyboard("{Enter}");
  await sentMessage(
    {
      context: expect.objectContaining({
        records: [expect.objectContaining({ kind: "response" })],
      }),
    },
    2,
  );

  // A failed start puts the message back after the draft typed meanwhile.
  holdFork = true;
  await sendImageToSideChat();
  await insertText("next draft");
  await vi.waitFor(() =>
    expect(dispatchedCommands().filter((command) => command.type === "thread.fork")).toHaveLength(
      3,
    ),
  );
  await rejectPendingCommand("Side chats are paused.");
  await expect.element(image).toBeVisible();
  await vi.waitFor(() =>
    expect((editor.element() as HTMLElement).innerText.split("\n").filter(Boolean)).toEqual([
      "next draft",
      "/side what is this?",
    ]),
  );
});

it("offers conversation-only rewind for a missing snapshot and keeps the draft on rejection", async () => {
  const modelSelection = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" };
  const base = threadWithHistory("conversation-rewind", 1, modelSelection);
  const at = base.runs[0]!.requestedAt;
  const thread: FakeThread = {
    ...base,
    providerThreads: [
      {
        id: ProviderThreadId.make("conversation-provider"),
        driver: ProviderDriverKind.make("codex"),
        providerInstanceId: modelSelection.instanceId,
        providerSessionId: ProviderSessionId.make("conversation-session"),
        appThreadId: base.id,
        ownerNodeId: null,
        nativeThreadRef: null,
        nativeConversationHeadRef: null,
        status: "idle",
        firstRunOrdinal: 1,
        lastRunOrdinal: 1,
        handoffIds: [],
        forkedFrom: null,
        createdAt: at,
        updatedAt: at,
      },
    ],
    checkpoints: [
      {
        id: CheckpointId.make("conversation-baseline"),
        threadId: base.id,
        scopeId: CheckpointScopeId.make("conversation-scope"),
        runId: null,
        nodeId: NodeId.make("conversation-node"),
        parentCheckpointId: null,
        ordinalWithinScope: 0,
        appRunOrdinal: null,
        ref: CheckpointRef.make("missing-baseline"),
        status: "missing",
        files: [],
        capturedAt: at,
      },
    ],
  };
  using _style = await installStyles();
  await using _server = installFakeServer([thread], {
    acceptCommands: true,
    holdCommand: (command) => command.type !== "thread.visit",
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const target = threadRef(thread.id);
  useComposerDraftStore.getState().setPrompt(target, "Keep this draft");
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${thread.id}`] }));
  await router.load();
  // AppRoot supplies its own router and the real timeline/confirmation/command hooks.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const edit = page.getByRole("button", { name: "Edit from here", exact: true });
  await expect.element(edit).toBeVisible();
  await vi.waitFor(() =>
    expect(dispatchedCommands().some((command) => command.type === "thread.visit")).toBe(true),
  );
  const beforeRewindCommands = [...dispatchedCommands()];
  await edit.click();
  await expect.element(page.getByRole("alertdialog")).toMatchTextContent("Files stay unchanged.");
  expect(page.getByRole("button", { name: /Revert (files|repositories) too/ }).query()).toBeNull();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(dispatchedCommands()).toEqual(beforeRewindCommands);
  await edit.click();
  await page.getByRole("button", { name: "Revert and keep changes", exact: true }).click();
  await vi.waitFor(() =>
    expect(dispatchedCommands()).toHaveLength(beforeRewindCommands.length + 1),
  );
  expect(dispatchedCommands().at(-1)).toMatchObject({
    type: "checkpoint.rollback",
    threadId: thread.id,
    restoreFiles: false,
    scopeId: "conversation-scope",
    checkpointId: "conversation-baseline",
  });
  await rejectPendingCommand("Synthetic rollback refused.");
  await expect
    .element(page.getByText("Synthetic rollback refused.", { exact: true }))
    .toBeVisible();
  expect(useComposerDraftStore.getState().getComposerDraft(target)?.prompt).toBe("Keep this draft");
});

it("sends selected models in order from an ordinary folder and restores failures for retry", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  await using _server = installFakeServer([]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-shared-folder-fanout");
  const drafts = useComposerDraftStore.getState();
  drafts.setProjectDraftThreadId(projectRef(PROJECT_ID), draftId, {
    threadId: ThreadId.make("fanout-draft"),
  });
  drafts.setPrompt(draftId, "Compare the two approaches");
  const firstReply = Promise.withResolvers<void>();
  const calls: Parameters<Launch>[0][] = [];
  using _reply = { [Symbol.dispose]: () => firstReply.resolve() };
  using _launch = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, (input) => {
    calls.push(input);
    const refused = Effect.fail(
      new OrchestrationV2ThreadLaunchError({
        commandId: input.commandId,
        projectId: input.projectId,
        message: "Synthetic launch refused.",
      }),
    );
    return calls.length === 1
      ? Effect.promise(() => firstReply.promise).pipe(Effect.andThen(refused))
      : refused;
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  // AppRoot supplies its own router and actual composer/send hooks.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const editor = page.getByTestId("composer-editor");
  await expect.element(editor).toHaveTextContent("Compare the two approaches");
  await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: /GPT-5\.4/ }).click();
  await page.getByRole("option", { name: /GPT-5\.5/ }).click({ modifiers: ["Shift"] });
  await userEvent.keyboard("{Escape}");
  await editor.click();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(calls).toHaveLength(2));
  expect(
    calls.map((call) => [
      call.modelSelection?.model,
      call.projectId,
      call.workspaceStrategy,
      call.initialMessage?.text,
    ]),
  ).toEqual([
    ["gpt-5.4", PROJECT_ID, { type: "root" }, "Compare the two approaches"],
    ["gpt-5.5", PROJECT_ID, { type: "root" }, "Compare the two approaches"],
  ]);
  expect(new Set(calls.map((call) => call.threadId)).size).toBe(2);
  firstReply.resolve();
  await expect.element(editor).toHaveTextContent("Compare the two approaches");
  const allowRetry = page.getByRole("button", { name: "Allow retry", exact: true });
  await expect.element(allowRetry).toHaveLength(2);
  for (const remaining of [1, 0]) {
    await allowRetry.first().click();
    await expect
      .element(page.getByRole("alertdialog"))
      .toMatchTextContent("Allow another send that could create a duplicate thread?");
    expect(calls).toHaveLength(2);
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
    await expect.element(allowRetry).toHaveLength(remaining);
  }
  await page.getByRole("button", { name: "Submit message", exact: true }).click();
  await vi.waitFor(() => expect(calls).toHaveLength(4));
  expect(calls.slice(2).map((call) => call.modelSelection?.model)).toEqual(["gpt-5.4", "gpt-5.5"]);
  await expect.element(editor).toHaveTextContent("Compare the two approaches");
});

it("opening Settings without a page event closes the composer model picker and permissions menu", async () => {
  using _style = await installStyles();
  await using _server = installFakeServer([]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("draft-29219");
  useComposerDraftStore.getState().setProjectDraftThreadId(projectRef(PROJECT_ID), draftId, {
    threadId: ThreadId.make("thread-29219"),
  });

  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();
  await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();
  const trigger = page.getByRole("button", { name: /GPT-5\.4/ });
  await expect.element(trigger).toBeVisible();
  await userEvent.click(trigger);
  const search = page.getByPlaceholder("Search models...");
  await expect.element(search).toBeVisible();

  // The desktop menu's open-settings accelerator navigates with no key or pointer event in the page.
  await act(() => router.navigate({ to: "/settings" }));
  await expect.element(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await expect.element(search).not.toBeInTheDocument();

  await act(() => router.navigate({ to: "/draft/$draftId", params: { draftId } }));
  await userEvent.click(page.getByTestId("composer-editor"));
  await userEvent.keyboard("{ControlOrMeta>}{Shift>}a{/Shift}{/ControlOrMeta}");
  // The modal Settings dialog aria-hides everything outside it, so match text, not role.
  const permissions = page.getByText("Allow commands and edits without prompts.").last();
  await expect.element(permissions).toBeVisible();
  await act(() => router.navigate({ to: "/settings" }));
  await expect.element(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
  await expect.element(permissions).not.toBeInTheDocument();
});

it("keeps open applications ungrouped and collapses inactive applications by stage", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  await using _server = installFakeServer([], {
    applications: (["draft", "sent", "sent", "rejected"] as const).map((status, index) => ({
      id: "913b122e-5d1b-4258-afbc-20a3652d811" + index,
      company: "Studio " + index,
      position: "Design",
      revision: 1,
      posting: "",
      status,
      deadline: "",
      notes: "",
      contact: "",
      workspaceRoot: "/workspace/application-" + index,
    })),
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const list = page.getByRole("navigation", { name: "Applications" });
  await expect.element(list.getByText("Studio 0")).toBeVisible();
  await expect.element(list.getByText("Open")).not.toBeInTheDocument();
  await expect.element(list.getByText("Offer")).not.toBeInTheDocument();
  const submitted = list.getByRole("button", { name: /Submitted/ });
  await expect.element(submitted.getByText("2")).toBeVisible();
  const openRow = list.getByText("Studio 0").element().getBoundingClientRect();
  const firstGroup = submitted.element().getBoundingClientRect();
  expect(openRow.bottom).toBeLessThan(window.innerHeight / 2);
  expect(firstGroup.top).toBeGreaterThan(window.innerHeight / 2);
  await submitted.click();
  await expect.element(list.getByText("Studio 1")).not.toBeInTheDocument();
  await expect.element(list.getByText("Studio 3")).not.toBeInTheDocument();
  await list.getByRole("button", { name: /Rejected/ }).click();
  await expect.element(list.getByText("Studio 3")).toBeVisible();
  await expect.element(list.getByText("Studio 0")).toBeVisible();
});

it("opens the new application dialog from the sidebar and dismisses it without navigation", async () => {
  using _style = await installStyles();
  await using _server = installFakeServer([], { applications: [] });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const dialog = page.getByRole("dialog", { name: "New application" });
  const openDialog = page.getByRole("button", { name: "New application", exact: true });
  await openDialog.click();
  await expect.element(dialog).toBeVisible();
  const backdrop = document.querySelector<HTMLElement>('[data-slot="dialog-backdrop"]');
  expect(backdrop).toBeVisible();
  expect(getComputedStyle(backdrop!).backdropFilter).toContain("blur(");
  await dialog.getByLabelText("Company").fill("Nordlicht");
  await dialog.getByLabelText("Position").fill("Design");
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("button", { name: "Back" }).click();
  await expect.element(dialog.getByLabelText("Company")).toHaveValue("Nordlicht");
  await userEvent.keyboard("{Escape}");
  const confirmation = page.getByRole("alertdialog", { name: "Unsaved changes" });
  await expect.element(confirmation).toBeVisible();
  await confirmation.getByRole("button", { name: "Keep editing" }).click();
  await expect.element(confirmation).not.toBeInTheDocument();
  await expect.element(dialog.getByLabelText("Company")).toHaveValue("Nordlicht");
  await expect.element(dialog.getByLabelText("Position")).toHaveValue("Design");

  await userEvent.keyboard("{Escape}");
  await confirmation.getByRole("button", { name: "Discard changes" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/");

  await openDialog.click();
  await expect.element(dialog.getByLabelText("Company")).toHaveValue("");
  await expect.element(dialog.getByLabelText("Position")).toHaveValue("");
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/");
});

it("keeps the form after an unconfirmed save and distinguishes conflicts from invalid templates", async () => {
  using _style = await installStyles();
  const saves: ApplicationSave[] = [];
  let catalogReads = 0;
  await using _server = installFakeServer([], {
    applications: [],
    applicationRequest: async (request) => {
      if (request.method === "GET") return Response.json({ postings: [], letters: [] });
      const input: ApplicationSave = await request.json();
      saves.push(input);
      if (saves.length === 1) return new Response(null, { status: 503 });
      if (saves.length === 2) return Response.json("conflict");
      if (saves.length === 3) return Response.json("templates");
      return Response.json({ ...input, revision: 1, workspaceRoot: "/workspace/new" });
    },
    documentRequest: async () => {
      catalogReads++;
      return Response.json({ type: "imports", items: [], templates: [] });
    },
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/"] }));
  await router.load();
  // AppRoot owns navigation between the dialog and the saved record.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await page.getByRole("button", { name: "New application", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New application" });
  await dialog.getByLabelText("Company").fill("Studio Anker");
  await dialog.getByLabelText("Position").fill("UX Design");
  await dialog.getByRole("button", { name: "Continue", exact: true }).click();
  const submit = dialog.getByRole("button", { name: "Create application" });
  const message = dialog.getByRole("alert");
  await expect.element(submit).toBeEnabled();
  const initialReads = catalogReads;
  await submit.click();
  await expect
    .element(message)
    .toHaveTextContent("Could not confirm the save. Try again with the same details.");
  await submit.click();
  await expect
    .element(message)
    .toHaveTextContent(
      "This application already exists with different details. Reload to see the saved version.",
    );
  expect(catalogReads).toBe(initialReads);
  await submit.click();
  await expect.element(message).toHaveTextContent("Check your template selection and try again.");
  await expect.element(submit).toBeEnabled();
  expect(catalogReads).toBeGreaterThan(initialReads);
  await submit.click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect
    .element(page.getByLabelText("Application navigation").getByText("Studio Anker"))
    .toBeVisible();
  expect(saves).toHaveLength(4);
  expect(saves[0]).toMatchObject({ company: "Studio Anker", position: "UX Design", revision: 0 });
  for (const attempt of saves) expect(attempt).toEqual(saves[0]);
});

it("opens the letter status from the sidebar and preserves typing when the generated text arrives", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const { application } = applicationFixture("913b122e-5d1b-4258-afbc-20a3652d811c", "Nordlicht");
  let letter: Letter = {
    applicationId: application.id,
    state: "running",
    revision: 1,
    startedAt: null,
    body: "",
  };
  await using _server = installFakeServer([], {
    applications: [application],
    documentRequest: async () =>
      Response.json({
        type: "library",
        library: { profile: { revision: 0, fields: [] }, document: null, templates: [] },
      }),
    applicationRequest: async (request) => {
      if (request.method === "GET") {
        const { applicationId, state, revision, startedAt } = letter;
        return Response.json({
          postings: [],
          letters: state === "saved" ? [] : [{ applicationId, state, revision, startedAt }],
        });
      }
      const command: LetterRequest = await request.json();
      if (command.applicationId !== application.id) return Response.json("missing");
      if (command.action === "save") {
        if (command.revision !== letter.revision) return Response.json("conflict");
        letter = { ...letter, state: "saved", revision: letter.revision + 1, body: command.body };
      }
      return Response.json(letter);
    },
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const sidebar = page.getByRole("navigation", { name: "Applications" });
  await sidebar.getByRole("button", { name: /Cover letter.*Writing/ }).click();
  const editor = page.getByRole("textbox", { name: "Cover letter draft" });
  await editor.fill("My own opening");
  letter = { ...letter, state: "review", revision: 2, body: "A generated suggestion" };
  window.dispatchEvent(new Event("online"));
  await expect.element(sidebar.getByRole("button", { name: /Cover letter.*Review/ })).toBeVisible();
  await expect.element(editor).toHaveValue("My own opening");
  await expect.element(editor).toHaveFocus();
  await page.getByText("Show saved text").click();
  await expect.element(page.getByText("A generated suggestion")).toBeVisible();
  await page.getByRole("button", { name: "Save text", exact: true }).click();
  await expect
    .element(sidebar.getByRole("button", { name: /Cover letter.*Review/ }))
    .not.toBeInTheDocument();
  expect(letter).toMatchObject({ state: "saved", body: "My own opening" });
});

it.each([false, true])(
  "continues a posting analysis in the sidebar and preserves manual changes until review and confirmation (response lost: %s)",
  async (loseResponse) => {
    using _drafts = isolatedDrafts();
    using _style = await installStyles();
    const existing = applicationFixture("913b122e-5d1b-4258-afbc-20a3652d811c", "Hafenwerk");
    const url = "https://example.org/jobs/123";
    let job: PostingAnalysis | undefined;
    let saved: ApplicationSave | undefined;
    await using _server = installFakeServer([], {
      applications: [existing.application],
      applicationRequest: async (request) => {
        if (request.method === "GET")
          return Response.json({ postings: job ? [job] : [], letters: [] });
        if (request.url.endsWith("/applications")) {
          const input: ApplicationSave = await request.json();
          const first = !saved;
          if (saved) expect(input).toEqual(saved);
          saved = input;
          job = undefined;
          if (loseResponse && first) return new Response(null, { status: 504 });
          return Response.json({ ...input, revision: 1, workspaceRoot: "/workspace/new" });
        }
        const command: AnalysisCommand = await request.json();
        if (command.action === "start" && command.url !== url) return Response.json("invalid");
        if (command.action === "start")
          job = {
            id: command.id,
            version: 1,
            url: command.url,
            host: "example.org",
            state: "running",
            startedAt: "2026-01-01T00:00:00.000Z",
            company: "",
            position: "",
            draft: command.draft,
            proposal: null,
          };
        return Response.json(job);
      },
    });
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    const router = getRouter(createMemoryHistory({ initialEntries: ["/"] }));
    await router.load();
    await using _app = await render(<AppRoot router={router} />, { router: false });
    const dialog = page.getByRole("dialog", { name: "New application" });
    const sidebar = page.getByRole("navigation", { name: "Applications" });
    await page.getByRole("button", { name: "New application", exact: true }).click();
    await dialog.getByLabelText("Job posting link").fill("invalid");
    await dialog.getByRole("button", { name: "Start analysis" }).click();
    await expect.element(dialog.getByRole("alert")).toBeVisible();
    await expect.element(dialog.getByLabelText("Job posting link")).toHaveValue("invalid");
    await dialog.getByLabelText("Job posting link").fill(url);
    expect(job).toBeUndefined();
    await dialog.getByRole("button", { name: "Start analysis" }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(page.getByRole("main").getByText("Hafenwerk")).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
    const group = sidebar.getByRole("button", { name: /In preparation/ });
    await group.click();
    await expect.element(group.getByText("Analysis", { exact: false })).toBeVisible();
    await group.click();
    const toggle = page.getByRole("button", { name: "Toggle main sidebar" });
    await toggle.click();
    await userEvent.unhover(toggle);
    await userEvent.hover(toggle);
    const tooltip = page.getByRole("tooltip");
    await expect.element(tooltip).toBeVisible();
    await expect.element(tooltip).toMatchTextContent(/example\.org.*Analysis/);
    await toggle.click();
    await sidebar.getByRole("button", { name: /example.org/ }).click();
    await dialog.getByLabelText("Position").fill("My role");
    if (!job) throw new Error("Missing preparation");
    const proposal = {
      company: "Nordlicht",
      position: "Designer",
      posting: "Text",
      contact: "",
      deadline: "",
    };
    job = { ...job, ...proposal, state: "review", proposal };
    window.dispatchEvent(new Event("online"));
    await expect.element(dialog.getByLabelText("Company")).toHaveValue("Nordlicht");
    await expect.element(dialog.getByLabelText("Position")).toHaveValue("My role");
    await dialog.getByText("Show suggestion").click();
    await expect.element(dialog.getByText("Designer")).toBeVisible();
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    expect(saved).toBeUndefined();
    await dialog.getByRole("button", { name: "Continue without templates" }).click();
    await dialog.getByRole("button", { name: "Create application" }).click();
    if (loseResponse) {
      await expect
        .element(dialog.getByRole("alert"))
        .toHaveTextContent("Could not confirm the save. Try again with the same details.");
      // The analysis disappears on successful creation, before this client can retry.
      window.dispatchEvent(new Event("online"));
      await expect.element(group).not.toBeInTheDocument();
      await dialog.getByRole("button", { name: "Create application" }).click();
    }
    await expect.element(dialog).not.toBeInTheDocument();
    expect(saved).toMatchObject({
      company: "Nordlicht",
      position: "My role",
      analysisVersion: 1,
      templates: { cv: null, cover: null },
    });
    await expect.element(group).not.toBeInTheDocument();
    await expect.element(sidebar.getByText("My role")).toBeVisible();
    await toggle.click();
    await userEvent.unhover(toggle);
    await userEvent.hover(toggle);
    await expect.element(tooltip).toMatchTextContent(/^Toggle main sidebar/);
    await toggle.click();
  },
);

it("reopens a phone preparation, asks for text and starts a retry only on explicit request", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  await page.viewport(360, 820);
  let job: PostingAnalysis = {
    id: "913b122e-5d1b-4258-afbc-20a3652d811c",
    version: 1,
    url: "https://example.org/jobs/456",
    host: "example.org",
    state: "input",
    startedAt: null,
    company: "",
    position: "",
    draft: {},
    proposal: null,
  };
  const running = {
    ...job,
    id: "132e5361-07aa-40de-a6bc-1ef09d13703d",
    host: "other.example.org",
    url: "https://other.example.org/1",
    company: "Hafenwerk",
    state: "running" as const,
  };
  await using _server = installFakeServer([], {
    applications: [],
    applicationRequest: async (request) => {
      if (request.method === "GET") return Response.json({ postings: [running, job], letters: [] });
      const command: AnalysisCommand = await request.json();
      if (command.action === "analyzeText")
        job = { ...job, draft: command.draft, version: 2, state: "queued" };
      return Response.json(job);
    },
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const toggle = page.getByRole("button", { name: "Toggle main sidebar" });
  await act(() => toggle.element().focus());
  await userEvent.tab({ shift: true });
  await userEvent.tab();
  await expect.element(toggle).toHaveFocus();
  const tooltip = page.getByRole("tooltip");
  await expect.element(tooltip).toBeVisible();
  await expect.element(toggle).toHaveAccessibleDescription(/example\.org.*Input.*Job 913b12/);
  await userEvent.keyboard("{Escape}");
  await expect.element(tooltip).not.toBeInTheDocument();
  await expect.element(toggle).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await page.getByRole("button", { name: /example.org/ }).click();
  const dialog = page.getByRole("dialog", { name: "New application" });
  const retry = dialog.getByRole("button", { name: "Analyze pasted text" });
  await expect.element(retry).toBeDisabled();
  await dialog.getByLabelText("Job posting", { exact: true }).fill("Manual job text");
  expect(job.state).toBe("input");
  await retry.click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(job.draft.posting).toBe("Manual job text");
  await page.getByRole("button", { name: "Show sidebar" }).click();
  await expect.element(page.getByRole("button", { name: /example.org.*Waiting/ })).toBeVisible();
  expect(router.state.location.pathname).toBe("/");
});

// A launch acknowledges the client's message ID. A separate generated ID
// would leave the optimistic message beside the one in the projection.
function firstReply(thread: FakeThread, { initialMessage }: Parameters<Launch>[0]): FakeThread {
  if (!initialMessage?.messageId || thread.runs.length !== 1)
    throw new Error("Expected one launch with a client message ID");
  const { messageId, text } = initialMessage;
  return {
    ...thread,
    runs: thread.runs.map((run) => ({ ...run, threadId: thread.id, userMessageId: messageId })),
    items: thread.items.map((item) =>
      item.type === "user_message"
        ? { ...item, threadId: thread.id, messageId, text }
        : { ...item, threadId: thread.id },
    ),
  };
}

function savedDocument(applicationId: string, kind: "cv" | "cover") {
  const templateId = "703a50d9-5178-4ed4-93e6-d75a47cb1422";
  const snapshot = (name: string, revision: number) => ({
    templateId,
    revision,
    fields: [{ key: "name", label: "Name", entries: [name] }],
  });
  let stored: Snapshot = snapshot("Saved Birke " + kind, 3);
  const changes: (DocumentRequest | LetterRequest)[] = [];
  const api = {
    applicationRequest: async (request: Request) => {
      if (request.method === "GET") return Response.json({ postings: [], letters: [] });
      const command: LetterRequest = await request.json();
      if (command.action !== "read") changes.push(command);
      return Response.json("missing");
    },
    documentRequest: async (request: Request) => {
      const input: DocumentRequest = await request.json();
      if (
        input.action === "library" &&
        input.applicationId === applicationId &&
        input.kind === kind
      )
        return Response.json({
          type: "library",
          library: {
            profile: { revision: 0, fields: [] },
            templates: [
              { id: templateId, name: "Classic", kind, version: 1, baseId: null, format: "docx" },
            ],
            document: stored,
          },
        });
      if (input.action === "save") {
        changes.push(input);
        stored = { ...input.document, revision: input.document.revision + 1 };
        return Response.json({ type: "saved" });
      }
      if (!["chatContext", "imports", "preview"].includes(input.action)) changes.push(input);
      return Response.json({ type: "error", reason: "invalid" });
    },
  };
  return { api, changes, snapshot };
}

it("keeps the first application send in its tab through draft promotion", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const id = "913b122e-5d1b-4258-afbc-20a3652d811c";
  const projectId = ProjectId.make("application-" + id);
  const thread = { ...threadWithHistory("application-send", 1), projectId };
  const { api, changes } = savedDocument(id, "cv");
  await using server = installFakeServer([], {
    ...api,
    acceptCommands: true,
    extraProjects: [{ id: projectId, title: "Old title" }],
    applications: [
      {
        id,
        company: "Nordlicht",
        position: "Design",
        revision: 1,
        posting: "Test",
        status: "draft",
        deadline: "",
        notes: "",
        contact: "",
        workspaceRoot: "/workspace/application",
      },
    ],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  // AppRoot alone does not install the application startup subscriptions.
  using _promotion = {
    [Symbol.dispose]: subscribeDraftThreadPromotion({
      registry: appAtomRegistry,
      threadShellAtom: threadShells.quietThreadShellAtom,
      threadRefsAtom: threadShells.threadRefsAtom,
    }),
  };
  const draftId = DraftId.make("draft-application-send");
  const drafts = useComposerDraftStore.getState();
  drafts.setProjectDraftThreadId(projectRef(projectId), draftId, { threadId: thread.id });
  drafts.setPrompt(draftId, "application-send: question 0");
  useRightPanelStore.getState().open(threadRef(thread.id), "assistant");
  const launch = vi.fn((request: Parameters<Launch>[0]) =>
    server.launch(firstReply(thread, request)),
  );
  using _launch = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, launch);
  const router = getRouter(createMemoryHistory({ initialEntries: [`/draft/${draftId}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const editor = page.getByTestId("composer-editor");
  await expect.element(editor).toHaveTextContent("application-send: question 0");
  await expect.element(page.getByRole("button", { name: /GPT-5\.4/ })).toBeVisible();
  expect(document.querySelector('[data-testid="sidebar-draft-row"]')).toBeNull();
  await expect.element(page.getByRole("button", { name: "Application context" })).toBeVisible();
  const details = page.getByRole("button", { name: "Toggle thread details panel" });
  const headerInset = (control: Element) => {
    const column = control.closest("[data-chat-column]");
    if (!column) throw new Error("Missing application column");
    return column.getBoundingClientRect().right - control.getBoundingClientRect().right;
  };
  await vi.waitFor(() => expect(headerInset(details.element())).toBeCloseTo(12, 0));
  const dialog = page.getByRole("dialog", { name: "Thread details" });
  await details.click();
  await expect.element(dialog).toBeVisible();
  expect(dialog.element().getBoundingClientRect().width).toBeGreaterThan(240);
  await userEvent.keyboard("{Escape}");
  await expect.element(editor).toHaveTextContent("application-send: question 0");
  expect(launch).not.toHaveBeenCalled();
  await page.viewport(1760, 980);
  await page.getByRole("button", { name: "CV", exact: true }).click();
  const field = page.getByRole("textbox", { name: "Name", exact: true });
  await field.fill("Unsaved during first send");
  await editor.click();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/threads/" + thread.id), {
    timeout: 4000,
  });
  await expect.element(editor).toBeVisible();
  await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
  await expect.element(field).toHaveValue("Unsaved during first send");
  expect(changes).toEqual([]);
  const context = page.getByRole("button", { name: "Application context" });
  await expect.element(context).toBeVisible();
  expect(context.element().textContent).not.toContain("Nordlicht");
  expect(context.element().textContent).not.toContain("Design");
  await expect.element(page.getByText("Nordlicht", { exact: true }).first()).toBeVisible();
  await expect.element(page.getByText("Design", { exact: true }).first()).toBeVisible();
  expect(launch).toHaveBeenCalledOnce();
  const messages = () =>
    dispatchedCommands().filter((command) => command.type === "message.dispatch");
  const sent = messages();
  await _app.unmount();
  const path = "/threads/" + thread.id;
  const reopened = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await reopened.load();
  // AppRoot owns the router for the restored thread.
  await using _restored = await render(<AppRoot router={reopened} />, { router: false });
  await expect.element(editor).toBeVisible();
  await expect.element(context).toBeVisible();
  expect(reopened.state.location.pathname).toBe(path);
  expect(launch).toHaveBeenCalledOnce();
  expect(messages()).toEqual(sent);
  await editor.click();
  await userEvent.keyboard("Follow up after reload{Enter}");
  await vi.waitFor(() => expect(messages()).toHaveLength(sent.length + 1));
  expect(messages().at(-1)).toMatchObject({ threadId: thread.id, text: "Follow up after reload" });
  expect(launch).toHaveBeenCalledOnce();

  await page.getByRole("button", { name: "Toggle right panel" }).click();
  await expect.element(context).not.toBeInTheDocument();
  const right = page.getByRole("button", { name: "Toggle right panel" });
  await vi.waitFor(() => expect(headerInset(right.element())).toBeCloseTo(12, 0));
  const gap =
    right.element().getBoundingClientRect().left - details.element().getBoundingClientRect().right;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(8);
  await details.click();
  await expect.element(dialog).toBeVisible();
  expect(dialog.element().getBoundingClientRect().width).toBeGreaterThan(240);
  await expect.element(context).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  expect(document.querySelector('[data-sidebar-row="application-send"]')).toBeNull();
});

function applicationFixture(id: string, company: string) {
  const projectId = ProjectId.make("application-" + id);
  const thread = { ...threadWithHistory(company, 1), projectId };
  return {
    project: { id: projectId, title: company },
    thread,
    application: {
      id,
      company,
      position: "Design",
      revision: 1,
      posting: "Test",
      status: "draft" as const,
      deadline: "",
      notes: "",
      contact: "",
      workspaceRoot: "/workspace/" + id,
    },
  };
}

it("opens a linked application chat on a fresh browser and respects the saved panel on return", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8175", "Canal");
  await using _server = installFakeServer([a.thread], {
    extraProjects: [a.project],
    applications: [a.application],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const path = "/threads/" + a.thread.id;
  const history = createMemoryHistory({ initialEntries: [path] });
  const router = getRouter(history);
  await router.load();
  // AppRoot owns the router. No local panel state was seeded for this link.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const title = page.getByLabelText("Application navigation").getByText("Canal", { exact: true });
  const question = page.getByText("Canal: question 0", { exact: true });
  await expect.element(title).toBeVisible();
  await expect.element(question).toBeVisible();
  expect(question.element().closest("[data-chat-column]")).toBeNull();
  await page.getByRole("button", { name: "Toggle right panel", exact: true }).click();
  await expect.element(question).not.toBeInTheDocument();
  await act(() => router.navigate({ to: "/chats" }));
  await expect
    .element(page.getByRole("main").getByRole("heading", { name: "Chats" }))
    .toBeVisible();
  await act(() => history.back());
  await expect.element(title).toBeVisible();
  await expect.element(question).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe(path);
  await page.getByRole("button", { name: "Toggle right panel", exact: true }).click();
  await expect.element(question).toBeVisible();
  expect(
    dispatchedCommands().filter(
      (command) => command.type === "thread.create" || command.type === "message.dispatch",
    ),
  ).toEqual([]);
});

it.each(["no other chats", "another chat", "only a local draft", "no matching application"])(
  "shows an unavailable link with %s without creating a conversation or selecting another application",
  async (reason) => {
    using _drafts = isolatedDrafts();
    using _style = await installStyles();
    const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8176", "Wharf");
    const b = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8177", "Elsewhere");
    const orphaned = reason === "no matching application";
    const threads = orphaned ? [a.thread] : reason === "another chat" ? [b.thread] : [];
    await using server = installFakeServer(threads, {
      extraProjects: orphaned ? [a.project, b.project] : [b.project],
      applications: [b.application],
    });
    const store = useComposerDraftStore.getState();
    if (reason === "only a local draft") {
      const draft = DraftId.make("elsewhere");
      store.setProjectDraftThreadId(projectRef(b.project.id), draft, { threadId: b.thread.id });
      store.setPrompt(draft, "Unsent draft for Elsewhere");
    }
    const before = useComposerDraftStore.getState();
    // Unknown fixture IDs normally wait for their first message. A real missing thread fails
    // its initial socket snapshot, then the native loader confirms the miss over HTTP.
    using _subscription = orphaned
      ? undefined
      : answerRpc(ORCHESTRATION_V2_WS_METHODS.subscribeThread, ({ threadId }) =>
          Stream.fail(
            new OrchestrationV2GetThreadProjectionError({
              threadId,
              message: `Failed to load orchestration V2 thread ${threadId}`,
            }),
          ),
        );
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    const path = "/threads/" + a.thread.id;
    const query = reason === "another chat" ? "" : "?prompt=Do+not+store+this";
    const router = getRouter(createMemoryHistory({ initialEntries: [path + query] }));
    await router.load();
    // AppRoot owns the router for this unavailable link.
    await using _app = await render(<AppRoot router={router} />, { router: false });
    const alert = page.getByRole("alert");
    await expect
      .element(
        alert.getByText(orphaned ? "Application not found" : "Chat not found", { exact: true }),
      )
      .toBeVisible();
    if (!orphaned) {
      expect(server.httpRequests).toContain(`/api/orchestration/threads/${a.thread.id}/bounded`);
    }
    expect(router.state.location.pathname).toBe(path);
    expect(server.threads).toEqual(threads);
    const after = useComposerDraftStore.getState();
    expect(after.draftThreadsByThreadKey).toEqual(before.draftThreadsByThreadKey);
    expect(after.draftsByThreadKey).toEqual(before.draftsByThreadKey);
    const other = page.getByRole("button", { name: /Elsewhere.*Design/ });
    await expect.element(other).toBeVisible();
    expect(other.element().hasAttribute("aria-current")).toBe(false);
    expect(document.querySelector('[data-testid="composer-editor"]')).toBeNull();
    await expect.element(page.getByLabelText("Application navigation")).not.toBeInTheDocument();
    expect(
      dispatchedCommands().filter(
        (command) => command.type === "thread.create" || command.type === "message.dispatch",
      ),
    ).toEqual([]);
    if (reason === "another chat") {
      const applications = page.getByRole("link", { name: "Applications", exact: true });
      await act(() => applications.element().focus());
      await userEvent.keyboard("{Enter}");
      await expect
        .element(
          page.getByLabelText("Application navigation").getByText("Elsewhere", { exact: true }),
        )
        .toBeVisible();
      expect(router.state.location.pathname).toBe("/");
      return;
    }
    await page.getByRole("link", { name: "Chats", exact: true }).click();
    await expect
      .element(page.getByRole("main").getByRole("heading", { name: "Chats" }))
      .toBeVisible();
  },
);

it("keeps a tagged chat hidden and ignores its linked prompt", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8179", "Wharf");
  await using server = installFakeServer([{ ...a.thread, tags: ["hidden"] }], {
    extraProjects: [a.project],
    applications: [a.application],
  });
  server.config = {
    ...server.config,
    settings: { ...server.config.settings, hideTaggedThreads: true, hiddenThreadTags: ["hidden"] },
  };
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const path = "/threads/" + a.thread.id + "?prompt=Not+for+this+chat";
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  // AppRoot owns the filtered shell and the redirect from a hidden thread.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByLabelText("Application navigation")).toBeVisible();
  expect(router.state.location.pathname).toBe("/");
  expect(useComposerDraftStore.getState().getComposerDraft(threadRef(a.thread.id))).toBeNull();
  await expect.element(page.getByTestId("composer-editor")).not.toBeInTheDocument();
  await expect.element(page.getByText("Wharf: question 0")).not.toBeInTheDocument();
});

it("keeps a failed connection distinct from a missing chat and retries the same link", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8178", "Jetty");
  await using server = installFakeServer([a.thread], {
    extraProjects: [a.project],
    applications: [a.application],
  });
  const connect = server.connect.bind(server);
  using connection = vi
    .spyOn(server, "connect")
    .mockReturnValueOnce(Effect.fail(new ConnectionError({ message: "Offline", blocked: true })));
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const path = "/threads/" + a.thread.id;
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  // AppRoot handles connection recovery and the original route together.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByText("Could not reach the server")).toBeVisible();
  expect(router.state.location.pathname).toBe(path);
  await expect.element(page.getByLabelText("Application navigation")).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect.element(page.getByText("Jetty: question 0")).toBeVisible();
  expect(router.state.location.pathname).toBe(path);

  // Another browser could have deleted this chat while disconnected. Cached
  // messages may remain visible, but a prompt must wait for the next snapshot.
  const held = Promise.withResolvers<void>();
  using _release = { [Symbol.dispose]: () => held.resolve() };
  connection.mockImplementation((target) =>
    Effect.promise(() => held.promise).pipe(Effect.andThen(connect(target))),
  );
  await act(() => {
    for (const closed of server.closed) {
      Deferred.doneUnsafe(closed, Effect.fail(new ConnectionError({ message: "Disconnected" })));
    }
  });
  await vi.waitFor(() => expect(appAtomRegistry.get(serverShell.statusAtom)).not.toBe("live"));
  await act(() => router.navigate({ href: path + "?prompt=After+reconnect" }));
  await expect.element(page.getByText("Jetty: question 0")).toBeVisible();
  expect(useComposerDraftStore.getState().getComposerDraft(threadRef(a.thread.id))).toBeNull();
  expect(router.state.location.searchStr).toContain("prompt=");
  held.resolve();
  await expect.element(page.getByTestId("composer-editor")).toHaveTextContent("After reconnect");
  expect(router.state.location.searchStr).toBe("");
});

it("retries a failed application lookup before accepting the linked prompt", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8180", "Riverside");
  let available = false;
  await using _server = installFakeServer([a.thread], {
    extraProjects: [a.project],
    applicationRequest: async (request) => {
      if (new URL(request.url).pathname.endsWith("/preparations")) {
        return Response.json({ postings: [], letters: [] });
      }
      return available ? Response.json([a.application]) : new Response(null, { status: 503 });
    },
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const path = "/threads/" + a.thread.id;
  const router = getRouter(
    createMemoryHistory({ initialEntries: [path + "?prompt=For+Riverside"] }),
  );
  await router.load();
  // AppRoot loads chat history and the application list independently.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByRole("alert")).toHaveTextContent("Could not load applications");
  expect(useComposerDraftStore.getState().getComposerDraft(threadRef(a.thread.id))).toBeNull();
  await expect.element(page.getByTestId("composer-editor")).not.toBeInTheDocument();
  available = true;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect.element(page.getByText("Riverside: question 0")).toBeVisible();
  await expect.element(page.getByTestId("composer-editor")).toHaveTextContent("For Riverside");
  expect(router.state.location.pathname).toBe(path);
  expect(router.state.location.searchStr).toBe("");
});

it.each(["a local draft", "an older thread"])(
  "keeps the application in the center when %s opens by thread link before its shell arrives",
  async (source) => {
    using _drafts = isolatedDrafts();
    using _style = await installStyles();
    const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8171", "Harbor");
    const local = source === "a local draft";
    const b = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8172", "Marina");
    await using server = installFakeServer(
      local ? [] : [b.thread, { ...a.thread, olderSettled: true }],
      {
        extraProjects: [b.project, a.project],
        applications: [b.application, a.application],
      },
    );
    // The full thread arrives before the summary of its family.
    using _family = answerRpc(ORCHESTRATION_V2_WS_METHODS.getThreadFamily, () => Effect.never);
    const held = Promise.withResolvers<void>();
    using _release = { [Symbol.dispose]: () => held.resolve() };
    const subscribe = server.handlers[ORCHESTRATION_V2_WS_METHODS.subscribeThread];
    if (!subscribe) throw new Error("Missing thread subscription fixture.");
    using _slow = local
      ? undefined
      : answerRpc(ORCHESTRATION_V2_WS_METHODS.subscribeThread, (input) =>
          Stream.unwrap(Effect.promise(() => held.promise).pipe(Effect.as(subscribe(input)))),
        );
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    if (local) {
      const draft = DraftId.make("harbor-draft");
      const store = useComposerDraftStore.getState();
      store.setProjectDraftThreadId(projectRef(a.project.id), draft, { threadId: a.thread.id });
      store.setPrompt(draft, "Only in the local draft");
    }
    useRightPanelStore.getState().open(threadRef(a.thread.id), "assistant");
    const path = "/threads/" + a.thread.id;
    const router = getRouter(
      createMemoryHistory({ initialEntries: [path + (local ? "" : "?prompt=Linked+note")] }),
    );
    await router.load();
    // AppRoot owns the router for the direct link.
    await using _app = await render(<AppRoot router={router} />, { router: false });
    const editor = page.getByTestId("composer-editor");
    if (local) await expect.element(editor).toHaveTextContent("Only in the local draft");
    else {
      await expect.element(page.getByRole("button", { name: /Marina.*Design/ })).toBeVisible();
      expect(router.state.location.pathname).toBe(path);
      expect(useComposerDraftStore.getState().getComposerDraft(threadRef(a.thread.id))).toBeNull();
      await expect.element(page.getByLabelText("Application navigation")).not.toBeInTheDocument();
      await expect
        .element(page.getByRole("status", { name: "Loading", exact: true }))
        .toBeVisible();
      await expect.element(editor).not.toBeInTheDocument();
      held.resolve();
      await expect.element(page.getByText("Harbor: question 0")).toBeVisible();
      await expect.element(editor).toHaveTextContent("Linked note");
      expect(router.state.location.searchStr).toBe("");
    }
    await expect.element(editor).toBeVisible();
    expect(editor.element().closest("[data-chat-column]") !== null).toBe(false);
    await expect
      .element(page.getByLabelText("Application navigation").getByText("Harbor", { exact: true }))
      .toBeVisible();
    expect(dispatchedCommands().filter((command) => command.type === "thread.create")).toEqual([]);
  },
);

it("restores each application's own section and unsent prompt across history and direct links", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  await page.viewport(1760, 980);
  const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8172", "Anker");
  const b = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8173", "Birke");
  const general = threadWithHistory("General", 1);
  await using _server = installFakeServer([a.thread, b.thread, general], {
    extraProjects: [a.project, b.project],
    applications: [a.application, b.application],
    documentRequest: async () =>
      Response.json({
        type: "library",
        library: { profile: { revision: 0, fields: [] }, document: null, templates: [] },
      }),
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  useRightPanelStore.getState().open(threadRef(a.thread.id), "assistant");
  const history = createMemoryHistory({ initialEntries: ["/threads/" + a.thread.id] });
  const router = getRouter(history);
  await router.load();
  // AppRoot owns the router and its in-memory history.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const editor = page.getByTestId("composer-editor");
  const navigation = page.getByLabelText("Application navigation");
  const section = navigation.getByRole("heading");
  const prompt = "Draft only for Anker";
  await page.getByRole("button", { name: "CV", exact: true }).click();
  await expect.element(section).toHaveTextContent("CV");
  await editor.click();
  await insertText(prompt);
  await expect.element(editor).toHaveTextContent(prompt);
  const sidebar = page.getByRole("navigation", { name: "Applications", exact: true });
  await sidebar.getByRole("button", { name: /Birke.*Design/ }).click();
  await expect.element(navigation.getByText("Birke", { exact: true })).toBeVisible();
  await expect.element(section).toHaveTextContent("Overview");
  await act(() => history.back());
  await expect.element(editor).toHaveTextContent(prompt);
  await expect.element(section).toHaveTextContent("CV");

  const open = (thread: FakeThread) =>
    act(() => router.navigate({ to: "/threads/$threadId", params: { threadId: thread.id } }));
  await open(b.thread);
  await expect.element(navigation.getByText("Birke", { exact: true })).toBeVisible();
  await expect.element(section).toHaveTextContent("Overview");
  await page.getByRole("button", { name: "Cover letter", exact: true }).click();
  await expect.element(section).toHaveTextContent("Cover letter");
  await open(general);
  await expect.element(page.getByText("General: question 0")).toBeVisible();
  expect(editor.element().textContent).not.toContain(prompt);
  await expect
    .element(page.getByRole("button", { name: "Application context" }))
    .not.toBeInTheDocument();
  await open(a.thread);
  await expect.element(editor).toHaveTextContent(prompt);
  await expect.element(section).toHaveTextContent("CV");
  await open(b.thread);
  await expect.element(section).toHaveTextContent("Cover letter");
  await act(() => router.navigate({ href: "/threads/" + b.thread.id + "?prompt=Only+Birke" }));
  await expect.element(editor).toHaveTextContent("Only Birke");
  expect(editor.element().textContent).toBe("Only Birke");
  expect(router.state.location.searchStr).toBe("");
  await expect.element(section).toHaveTextContent("Cover letter");
  await open(a.thread);
  await expect.element(editor).toHaveTextContent(prompt);
  expect(dispatchedCommands().filter((command) => command.type === "message.dispatch")).toEqual([]);
});

// Memory history skips blockers on back and forward. A same-origin frame gives
// the router real popstate events without navigating the test runner.
async function applicationHistory(path: string) {
  const frame = document.createElement("iframe");
  frame.hidden = true;
  frame.src = "/favicon-16x16.png";
  await new Promise<void>((resolve) => {
    frame.onload = () => resolve();
    document.body.append(frame);
  });
  const win = frame.contentWindow!;
  win.history.replaceState(null, "", path);
  const history = createBrowserHistory({ window: win });
  return {
    history,
    win,
    [Symbol.dispose]() {
      history.destroy();
      frame.remove();
    },
  };
}

it("restores applications without a chat on reload, back and forward and guards edits on the same path", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const key = "paperkite:selected-application";
  const previous = localStorage.getItem(key);
  using _selection = {
    [Symbol.dispose]() {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    },
  };
  localStorage.removeItem(key);
  await page.viewport(1480, 910);
  const a = applicationFixture("28f9d4e4-738e-4439-a9fa-80787139434d", "Anker");
  const b = applicationFixture("220ad70f-6f9e-4e51-958b-acb0f26c2213", "Birke");
  const applications = [a.application, b.application];
  const letter = { applicationId: b.application.id, state: "review", revision: 1, startedAt: null };
  const writes: unknown[] = [];
  await using _server = installFakeServer([], {
    applications,
    applicationRequest: async (request) => {
      if (request.method === "GET") return Response.json({ postings: [], letters: [letter] });
      const input: LetterRequest = await request.json();
      if (input.action !== "read") writes.push(input);
      return Response.json(
        input.applicationId === letter.applicationId ? { ...letter, body: "For Birke" } : "missing",
      );
    },
    documentRequest: async () =>
      Response.json({
        type: "library",
        library: { profile: { revision: 0, fields: [] }, document: null, templates: [] },
      }),
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const before = useComposerDraftStore.getState();
  using visit = await applicationHistory("/");
  const router = getRouter(visit.history);
  await router.load();
  // AppRoot owns the router for the frame's browser history.
  await using app = await render(<AppRoot router={router} />, { router: false });
  const navigation = page.getByLabelText("Application navigation");
  const sidebar = page.getByRole("navigation", { name: "Applications", exact: true });
  const row = (company: string) =>
    sidebar.getByRole("button", { name: new RegExp(company + ".*Design") });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = page.getByRole("textbox", { name: "Cover letter draft" });
  const dialog = page.getByRole("alertdialog");
  const check = async (company: string, area: string) => {
    await expect.element(navigation.getByText(company, { exact: true })).toBeVisible();
    await expect.element(navigation.getByRole("heading")).toHaveTextContent(area);
    await expect.element(row(company)).toHaveAttribute("aria-current", "page");
    await expect.element(page.getByTestId("composer-editor")).not.toBeInTheDocument();
    expect(visit.win.location.pathname).toBe("/");
  };
  await check("Anker", "Overview");
  await expect.element(button("Record submission")).toBeVisible();
  const length = visit.history.length;
  await button("CV").click();
  await check("Anker", "CV");
  await row("Birke").click();
  await button("CV").click();
  await check("Birke", "CV");
  await row("Anker").click();
  await check("Anker", "CV");
  await row("Anker").click();
  expect(visit.history.length).toBe(length + 2);

  await sidebar.getByRole("button", { name: /Cover letter.*Review/ }).click();
  await check("Birke", "Cover letter");
  await expect.element(field).toHaveValue("For Birke");
  const index = visit.history.location.state.__TSR_index;
  expect(visit.history.length).toBe(length + 3);
  await field.fill("Unsaved Birke");
  visit.history.back();
  await expect.element(dialog).toBeVisible();
  await button("Keep editing").click();
  await vi.waitFor(() => expect(visit.win.history.state.__TSR_index).toBe(index));
  await expect.element(field).toHaveValue("Unsaved Birke");
  visit.history.back();
  await button("Discard changes").click();
  await check("Anker", "CV");
  await app.unmount();

  // Another tab most recently opened Birke. This entry still belongs to Anker.
  localStorage.setItem(key, JSON.stringify(b.application.id));
  const reopened = getRouter(visit.history);
  await reopened.load();
  // Recreate the application with only the browser's persisted state.
  await using reloaded = await render(<AppRoot router={reopened} />, { router: false });
  await check("Anker", "CV");
  visit.history.forward();
  await check("Birke", "Cover letter");
  await expect.element(field).toHaveValue("For Birke");
  expect(visit.history.length).toBe(length + 3);
  await reloaded.unmount();

  // A stale entry must not silently open the remaining application.
  applications.pop();
  const stale = getRouter(visit.history);
  await stale.load();
  await using _missing = await render(<AppRoot router={stale} />, { router: false });
  await expect.element(page.getByRole("alert")).toHaveTextContent("Application not found");
  await expect.element(navigation).not.toBeInTheDocument();
  await page.getByRole("link", { name: "Applications", exact: true }).click();
  await check("Anker", "Overview");
  expect(writes).toEqual([]);
  expect(useComposerDraftStore.getState().draftThreadsByThreadKey).toEqual(
    before.draftThreadsByThreadKey,
  );
  expect(
    dispatchedCommands().filter(
      (command) => command.type === "thread.create" || command.type === "message.dispatch",
    ),
  ).toEqual([]);
});

it("keeps an edited application with its own chat through back, forward, discard and save", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const a = applicationFixture("47c2c581-c0d5-48bc-82be-977ac1f0882a", "Anker");
  const b = applicationFixture("b36a2d37-4601-4adf-9408-20ce91451c33", "Birke");
  const saves: ApplicationSave[] = [];
  await using _server = installFakeServer([a.thread, b.thread], {
    extraProjects: [a.project, b.project],
    applications: [a.application, b.application],
    applicationRequest: async (request) => {
      if (request.method === "GET") return Response.json({ postings: [], letters: [] });
      const input: ApplicationSave = await request.json();
      saves.push(input);
      return Response.json({ ...b.application, ...input, revision: input.revision + 1 });
    },
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  useRightPanelStore.getState().open(threadRef(b.thread.id), "assistant");
  const pathA = "/threads/" + a.thread.id;
  const pathB = "/threads/" + b.thread.id;
  using visit = await applicationHistory(pathA);
  const router = getRouter(visit.history);
  await router.load();
  // AppRoot owns the router for the entire browser history.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const editor = page.getByTestId("composer-editor");
  const navigation = page.getByLabelText("Application navigation");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const notes = page.getByRole("textbox", { name: "Notes", exact: true });
  const dialog = page.getByRole("alertdialog");
  await expect.element(page.getByText("Anker: question 0")).toBeVisible();
  await editor.click();
  await insertText("Draft for A");
  await expect.element(editor).toHaveTextContent("Draft for A");
  await page.getByRole("button", { name: /Birke.*Design/ }).click();
  await expect.element(navigation.getByText("Birke", { exact: true })).toBeVisible();
  expect(router.state.location.pathname).toBe("/");
  await button("Toggle right panel").click();
  await expect.element(page.getByText("Birke: question 0", { exact: true })).toBeVisible();
  expect(router.state.location.pathname).toBe(pathB);
  await editor.click();
  await insertText("Draft for B");
  await expect.element(editor).toHaveTextContent("Draft for B");
  const length = visit.history.length;
  await button("Edit").click();
  await notes.fill("Only for B");
  await button("Cancel").click();
  await button("Keep editing").click();
  await expect.element(dialog).not.toBeInTheDocument();

  visit.history.back();
  await vi.waitFor(() => expect(visit.win.location.pathname).toBe("/"));
  await expect.element(dialog).toBeVisible();
  visit.history.back();
  await vi.waitFor(() => expect(visit.win.location.pathname).toBe(pathA));
  expect(dialog.elements()).toHaveLength(1);
  expect(router.state.location.pathname).toBe(pathB);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(visit.win.location.pathname).toBe(pathB));
  await expect.element(notes).toHaveValue("Only for B");
  await expect.element(editor).toHaveTextContent("Draft for B");
  await expect.element(page.getByText("Anker: question 0")).not.toBeInTheDocument();
  expect(saves).toEqual([]);
  await button("Save").click();
  // The pending form already contains the same text as the saved overview.
  await expect.element(notes).not.toBeInTheDocument();
  await expect.element(page.getByText("Only for B")).toBeVisible();
  expect(saves).toMatchObject([{ id: b.application.id, revision: 1, notes: "Only for B" }]);
  visit.history.back();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/"));
  await expect.element(navigation.getByText("Birke", { exact: true })).toBeVisible();
  await button("Edit").click();
  await notes.fill("Discard this note");
  visit.history.back();
  await button("Discard changes").click();
  await expect.element(page.getByText("Anker: question 0")).toBeVisible();
  await expect.element(editor).toHaveTextContent("Draft for A");
  await expect.element(notes).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe(pathA);

  await button("Edit").click();
  await notes.fill("Keep A");
  visit.history.forward();
  await button("Keep editing").click();
  await vi.waitFor(() => expect(visit.win.location.pathname).toBe(pathA));
  await expect.element(notes).toHaveValue("Keep A");
  visit.history.forward();
  await button("Discard changes").click();
  await expect.element(navigation.getByText("Birke", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Only for B")).toBeVisible();
  visit.history.forward();
  await expect.element(editor).toHaveTextContent("Draft for B");
  expect(visit.history.length).toBe(length);
  expect(saves).toHaveLength(1);
});

it.each(["cv", "cover"] as const)(
  "protects a local %s on the way back from the chat and forward from the overview",
  async (kind) => {
    using _drafts = isolatedDrafts();
    using _style = await installStyles();
    const narrow = kind === "cover";
    await page.viewport(narrow ? 1120 : 1760, 960);
    const b = applicationFixture("b36a2d37-4601-4adf-9408-20ce91451c33", "Birke-" + kind);
    const { api, changes, snapshot } = savedDocument(b.application.id, kind);
    await using _server = installFakeServer([b.thread], {
      extraProjects: [b.project],
      applications: [b.application],
      ...api,
    });
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    useRightPanelStore.getState().open(threadRef(b.thread.id), "assistant");
    using visit = await applicationHistory("/");
    const router = getRouter(visit.history);
    await router.load();
    // AppRoot owns the router for the entire browser history.
    await using _app = await render(<AppRoot router={router} />, { router: false });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const field = page.getByRole("textbox", { name: "Name", exact: true });
    const dialog = page.getByRole("alertdialog");
    const chat = page.getByText(b.application.company + ": question 0", { exact: true });
    const path = "/threads/" + b.thread.id;
    await button("Toggle right panel").click();
    await expect.element(chat).toBeVisible();
    if (narrow) {
      await page.getByRole("combobox", { name: "Application sections" }).click();
      await page.getByRole("option", { name: "Cover letter" }).click();
    } else await button("CV").click();
    await expect.element(field).toHaveValue("Saved Birke " + kind);
    const length = visit.history.length;
    const updated = "Edited Birke " + kind;
    await field.fill(updated);
    await expect.element(button("Discard")).toBeVisible();
    visit.history.back();
    await vi.waitFor(() => expect(visit.win.location.pathname).toBe("/"));
    await vi.waitFor(() => expect(dialog.elements()).toHaveLength(1));
    await expect.element(dialog).toBeVisible();
    await button("Keep editing").click();
    await vi.waitFor(() => expect(visit.win.location.pathname).toBe(path));
    await expect.element(chat).toBeVisible();
    await expect.element(field).toHaveValue(updated);
    expect(changes).toEqual([]);

    await button("Save changes").click();
    await expect.element(button("Create PDF")).toBeEnabled();
    expect(changes).toEqual([
      { action: "save", applicationId: b.application.id, kind, document: snapshot(updated, 3) },
    ]);
    visit.history.back();
    await expect.element(chat).not.toBeInTheDocument();
    await expect.element(field).toHaveValue(updated);
    expect(router.state.location.pathname).toBe("/");
    await field.fill("Undo by hand");
    await field.fill(updated);
    await expect.element(button("Save changes")).toBeDisabled();
    await field.fill("Not saved");
    visit.history.forward();
    await expect.element(dialog).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(visit.win.location.pathname).toBe("/"));
    await expect.element(field).toHaveValue("Not saved");
    visit.history.forward();
    await button("Discard changes").click();
    await expect.element(chat).toBeVisible();
    await expect.element(field).toHaveValue(updated);
    expect(visit.history.length).toBe(length);
    // Opening the panel from the overview goes through both a local control and the router.
    visit.history.back();
    await expect.element(chat).not.toBeInTheDocument();
    await field.fill("Discard once");
    await button("Toggle right panel").click();
    await button("Discard changes").click();
    await expect.element(chat).toBeVisible();
    await expect.element(field).toHaveValue(updated);
    await expect.element(dialog).not.toBeInTheDocument();
    expect(changes).toHaveLength(1);
    expect(dispatchedCommands().filter((command) => command.type === "message.dispatch")).toEqual(
      [],
    );
  },
);

it("finds and opens a general chat behind 50 newer application matches", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  await page.viewport(1400, 900);
  const target = threadWithHistory("visible-answer", 1);
  const application = ProjectId.make("application-00000000-0000-4000-8000-000000000044");
  const hidden = Array.from({ length: 50 }, (_, index) => ({
    ...threadWithHistory("private-" + index, 1),
    projectId: application,
  }));
  await using _server = installFakeServer([target, ...hidden], {
    applications: [],
    extraProjects: [{ id: application, title: "Hidden application" }],
  });
  const requests: Array<ReadonlyArray<ProjectId> | undefined> = [];
  using _search = answerRpc(ORCHESTRATION_V2_WS_METHODS.searchThreads, (input) => {
    requests.push(input.projectIds);
    const matches = [...hidden, target].map((thread) => ({
      threadId: thread.id,
      projectId: thread.projectId ?? PROJECT_ID,
      source: "assistant" as const,
      snippet: "checked Sidebar.tsx",
      messageCreatedAt: null,
    }));
    return Effect.succeed({
      matches: matches
        .filter((hit) => input.projectIds?.includes(hit.projectId) ?? true)
        .slice(0, 50),
    });
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/chats"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await userEvent.fill(page.getByRole("combobox", { name: "Search threads" }), "checked");
  await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0));
  expect(requests.at(-1)).toEqual([PROJECT_ID]);
  const result = page.getByRole("option", { name: /Thread visible-answer/ });
  await expect.element(result).toBeVisible();
  await expect
    .element(page.getByRole("option", { name: /Thread private-/ }))
    .not.toBeInTheDocument();
  await result.click();
  await expect.element(page.getByText("visible-answer: question 0", { exact: true })).toBeVisible();
  expect(router.state.location.pathname).toBe("/threads/" + target.id);
});

it("blocks a second general chat start and enables both controls after a failure", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  await using server = installFakeServer([], { applications: [] });
  server.config = { ...server.config, scratchWorkspaceRoot: "/workspace/render" };
  const held = Promise.withResolvers<void>();
  using _reply = { [Symbol.dispose]: () => held.resolve() };
  const ensure = vi.fn(() =>
    Effect.promise(() => held.promise).pipe(
      Effect.andThen(
        Effect.fail(new OrchestrationDispatchCommandError({ message: "Workspace unavailable" })),
      ),
    ),
  );
  using _scratch = answerRpc(WS_METHODS.projectsEnsureScratch, ensure);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/chats"] }));
  await router.load();
  // AppRoot owns the router for the failed start.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const home = page.getByRole("main").getByRole("button", { name: "New chat", exact: true });
  const sidebar = page
    .getByRole("navigation", { name: "Threads", exact: true })
    .getByRole("button", { name: "New chat", exact: true });
  await home.click();
  await vi.waitFor(() => expect(ensure).toHaveBeenCalledOnce());
  await expect.element(home).toBeDisabled();
  await expect.element(sidebar).toBeDisabled();
  // Hit the disabled control now instead of waiting for the reply to enable it.
  await sidebar.click({ force: true });
  held.resolve();
  await expect.element(home).toBeEnabled();
  await expect.element(sidebar).toBeEnabled();
  expect(ensure).toHaveBeenCalledOnce();
  expect(router.state.location.pathname).toBe("/chats");
  await expect.element(page.getByTestId("composer-editor")).not.toBeInTheDocument();
});

it("starts a general chat without applications and keeps it through first send and reload", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  await using server = installFakeServer([], { applications: [] });
  server.config = { ...server.config, scratchWorkspaceRoot: "/workspace/render" };
  // Starting through the project command reads workspace settings before launching.
  using _file = answerRpc(WS_METHODS.projectsReadFile, ({ relativePath }) =>
    Effect.succeed({ relativePath, contents: "{}", byteLength: 2, truncated: false }),
  );
  const ensure = vi.fn(() => Effect.succeed({ projectId: PROJECT_ID }));
  using _scratch = answerRpc(WS_METHODS.projectsEnsureScratch, ensure);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  using _promotion = {
    [Symbol.dispose]: subscribeDraftThreadPromotion({
      registry: appAtomRegistry,
      threadShellAtom: threadShells.quietThreadShellAtom,
      threadRefsAtom: threadShells.threadRefsAtom,
    }),
  };
  const router = getRouter(createMemoryHistory({ initialEntries: ["/"] }));
  await router.load();
  // AppRoot owns the router for both visits.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const switcher = page.getByRole("group", { name: "Workspace", exact: true });
  const chats = switcher.getByRole("button", { name: "Chats", exact: true });
  await expect.element(chats).toBeVisible();
  await act(() => chats.element().focus());
  await userEvent.keyboard("{Enter}");
  const home = page.getByRole("main");
  await expect.element(home.getByRole("heading", { name: "Chats" })).toBeVisible();
  expect(ensure).not.toHaveBeenCalled();
  await home.getByRole("button", { name: "New chat" }).click();
  const editor = page.getByTestId("composer-editor");
  await expect.element(editor).toBeVisible();
  expect(ensure).toHaveBeenCalledOnce();
  const draftId = DraftId.make(router.state.location.pathname.slice("/draft/".length));
  const draft = useComposerDraftStore.getState().getDraftSession(draftId);
  expect(draft?.projectId).toBe(PROJECT_ID);
  if (!draft) throw new Error("Missing general draft");
  const thread = { ...threadWithHistory("General", 1), id: draft.threadId };
  const launch = vi.fn((request: Parameters<Launch>[0]) =>
    server.launch(firstReply(thread, request)),
  );
  using _launch = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, launch);
  expect(editor.element().closest("[data-chat-column]")).not.toBeNull();
  await expect.element(page.getByRole("button", { name: /GPT-5\.4/ })).toBeVisible();
  await editor.click();
  await insertText("General: question 0");
  await userEvent.keyboard("{Enter}");
  const path = "/threads/" + thread.id;
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(path), { timeout: 4000 });
  const answer = page.getByText("Answer 0 for General.", { exact: false });
  const question = page.getByText("General: question 0", { exact: true });
  await expect.element(answer).toBeVisible();
  await expect.element(question).toBeVisible();
  expect(question.elements()).toHaveLength(1);
  await _app.unmount();
  const reopened = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await reopened.load();
  // Re-enter via the saved server link, without first visiting a project or settings.
  await using _restored = await render(<AppRoot router={reopened} />, { router: false });
  await expect.element(answer).toBeVisible();
  await expect.element(question).toBeVisible();
  expect(question.elements()).toHaveLength(1);
  await expect.element(chats).toHaveAttribute("aria-pressed", "true");
  await expect
    .element(page.getByRole("button", { name: "Application context" }))
    .not.toBeInTheDocument();
  expect(launch).toHaveBeenCalledOnce();
  expect(ensure).toHaveBeenCalledOnce();
});

it("separates the native chat list from applications without losing drafts or replacing existing chats", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8174", "Haven");
  const general = threadWithHistory("Interview", 1);
  const management = threadWithHistory("Template help", 1);
  await using server = installFakeServer([a.thread, general, management], {
    extraProjects: [a.project],
    applications: [a.application],
  });
  server.config = { ...server.config, scratchWorkspaceRoot: "/workspace/render" };
  const ensure = vi.fn(() => Effect.succeed({ projectId: PROJECT_ID }));
  using _scratch = answerRpc(WS_METHODS.projectsEnsureScratch, ensure);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  useRightPanelStore.getState().open(threadRef(a.thread.id), "assistant");
  const history = createMemoryHistory({ initialEntries: ["/threads/" + a.thread.id] });
  const router = getRouter(history);
  await router.load();
  // AppRoot owns the router for the application and the two independent conversations.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const switcher = page.getByRole("group", { name: "Workspace", exact: true });
  const apps = switcher.getByRole("button", { name: "Applications", exact: true });
  const chats = switcher.getByRole("button", { name: "Chats", exact: true });
  const list = page.getByRole("navigation", { name: "Applications", exact: true });
  const editor = page.getByTestId("composer-editor");
  await expect.element(list.getByText("Haven")).toBeVisible();
  await expect.element(page.getByText(management.title, { exact: true })).not.toBeInTheDocument();
  await editor.click();
  await insertText("Only for Haven");
  await chats.click();
  await expect.element(list).not.toBeInTheDocument();
  await expect.element(page.getByText(general.title, { exact: true })).toBeVisible();
  await expect.element(page.getByText(a.thread.title, { exact: true })).not.toBeInTheDocument();
  await page.getByText(management.title, { exact: true }).click();
  await expect.element(page.getByText("Template help: question 0")).toBeVisible();
  expect(router.state.location.pathname).toBe("/threads/" + management.id);
  expect(ensure).not.toHaveBeenCalled();
  await editor.click();
  await insertText("Only for templates");
  await apps.click();
  await expect.element(list.getByText("Haven")).toBeVisible();
  await act(() => history.back());
  await expect.element(editor).toHaveTextContent("Only for templates");
  await page
    .getByRole("navigation", { name: "Threads", exact: true })
    .getByRole("button", { name: "New chat", exact: true })
    .click();
  await vi.waitFor(() => expect(router.state.location.pathname).toMatch(/^\/draft\//));
  expect(ensure).toHaveBeenCalledOnce();
  expect(
    useComposerDraftStore
      .getState()
      .getDraftSession(DraftId.make(router.state.location.pathname.slice("/draft/".length)))
      ?.projectId,
  ).toBe(PROJECT_ID);
  await act(() => router.navigate({ to: "/threads/$threadId", params: { threadId: a.thread.id } }));
  await expect.element(editor).toHaveTextContent("Only for Haven");
  await expect.element(apps).toHaveAttribute("aria-pressed", "true");
  expect(
    dispatchedCommands().filter(
      (command) => command.type === "thread.create" || command.type === "message.dispatch",
    ),
  ).toEqual([]);
});

it("keeps the task behind a scheduled result when switching between chats, template help and a CV", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  await page.viewport(1760, 980);
  const app = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8178", "Meadow");
  const general = threadWithHistory("Interview practice", 1);
  // A copied template question is an ordinary conversation. Only the scheduled message is attributed.
  const help = threadWithHistory("Template question", 1);
  const taskId = ScheduledTaskId.make("scheduled-result");
  const history = threadWithHistory("Opportunities", 1);
  const result = {
    ...history,
    projectId: ProjectId.make("separate-search"),
    items: history.items.map((item) =>
      item.type === "user_message" ? { ...item, scheduledTaskId: taskId } : item,
    ),
  };
  await using _server = installFakeServer([app.thread, general, help, result], {
    extraProjects: [app.project, { id: result.projectId, title: "Research" }],
    applications: [app.application],
    documentRequest: async () =>
      Response.json({
        type: "library",
        library: { profile: { revision: 0, fields: [] }, document: null, templates: [] },
      }),
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/threads/" + app.thread.id] }));
  await router.load();
  // AppRoot owns the router for the entire visit.
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await page.getByRole("button", { name: "CV", exact: true }).click();
  const editor = page.getByTestId("composer-editor");
  await editor.click();
  await insertText("Only Meadow");
  await expect.element(editor).toHaveTextContent("Only Meadow");
  await page
    .getByRole("group", { name: "Workspace", exact: true })
    .getByRole("button", { name: "Chats", exact: true })
    .click();
  const list = page.getByRole("navigation", { name: "Threads", exact: true });
  const automation = page.getByRole("button", { name: /^Automation/ });
  for (const chat of [general, help, result]) {
    await list.getByText(chat.title, { exact: true }).click();
    await expect
      .element(page.getByText("Answer 0 for " + chat.id + ".", { exact: true }))
      .toBeVisible();
    expect(router.state.location.pathname).toBe("/threads/" + chat.id);
    expect(editor.element().textContent).not.toContain("Only Meadow");
    await expect
      .element(page.getByRole("button", { name: "Application context" }))
      .not.toBeInTheDocument();
    if (chat !== result) await expect.element(automation).not.toBeInTheDocument();
  }
  await automation.click();
  const link = page.getByRole("link", { name: "Open automation" });
  await expect.element(link).toBeInTheDocument();
  expect(link.element().getAttribute("href")).toContain("taskId=" + taskId);
  await act(() =>
    router.navigate({ to: "/threads/$threadId", params: { threadId: app.thread.id } }),
  );
  await expect.element(editor).toHaveTextContent("Only Meadow");
  await expect
    .element(page.getByLabelText("Application navigation").getByRole("heading"))
    .toHaveTextContent("CV");
  expect(
    dispatchedCommands().filter(
      (command) => command.type === "thread.create" || command.type === "message.dispatch",
    ),
  ).toEqual([]);
});

async function revealClosedChats() {
  const recent = page.getByRole("button", { name: /^Recently closed/ });
  await expect.element(recent).toBeVisible();
  if (recent.element().getAttribute("aria-expanded") === "false") await recent.click();
}

async function deleteChat(title: string) {
  await page.getByRole("button", { name: "More actions for " + title, exact: true }).click();
  await page.getByRole("menuitem", { name: 'Delete chat "' + title + '"', exact: true }).click();
}

it("creates an independent application chat and keeps its draft across tab close, reopen and confirmed deletion", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8111", "Designers");
  const b = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8112", "Writers");
  await using server = installFakeServer([a.thread, b.thread], {
    acceptCommands: true,
    extraProjects: [a.project, b.project],
    applications: [a.application, b.application],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  useRightPanelStore.getState().open(threadRef(a.thread.id), "assistant");
  const path = "/threads/" + a.thread.id;
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  // AppRoot owns the router for the application.
  await using screen = await render(<AppRoot router={router} />, { router: false });
  const add = screen.getByRole("button", { name: "Add panel surface" });
  await expect.element(add).toBeVisible();
  await add.click();
  await page.getByRole("menuitem", { name: /New chat/ }).click();
  const pane = page.getByTestId("side-thread-pane");
  await expect.element(pane.getByRole("button", { name: "Application context" })).toBeVisible();
  const create = dispatchedCommands().find((c) => c.type === "thread.create");
  expect(create).toMatchObject({ projectId: a.project.id, title: "New thread" });
  expect(
    dispatchedCommands().some((c) => c.type === "thread.fork" || c.type === "message.dispatch"),
  ).toBe(false);
  const editor = pane.getByTestId("composer-editor");
  await editor.click();
  await insertText("Local draft");
  await expect.element(editor).toHaveTextContent("Local draft");
  await page.getByRole("button", { name: "Close Draft", exact: true }).click();
  await expect.element(pane).not.toBeInTheDocument();
  expect(dispatchedCommands().some((c) => c.type === "thread.delete")).toBe(false);
  await add.click();
  await page.getByRole("menuitem", { name: /Chats and subagents/ }).click();
  const chats = page.getByRole("region", { name: "Chats", exact: true });
  await expect.element(chats).toBeVisible();
  await expect.element(chats.getByText(b.thread.title, { exact: true })).not.toBeInTheDocument();
  await revealClosedChats();
  const draft = chats.getByRole("button", { name: /^Draft.*Unsent draft.*Local draft/ });
  await expect.element(draft.getByRole("img", { name: "Unsent draft" })).toBeVisible();
  await draft.click();
  await expect.element(editor).toHaveTextContent("Local draft");
  await page.getByRole("button", { name: "Chats and subagents", exact: true }).click();
  using confirmation = vi
    .spyOn(readLocalApi()!.dialogs, "confirm")
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true);
  await deleteChat("Draft");
  expect(confirmation).toHaveBeenCalledOnce();
  expect(server.threads.some((t) => t.id === create?.threadId)).toBe(true);
  await deleteChat("Draft");
  await expect
    .element(chats.getByRole("button", { name: "More actions for Draft" }))
    .not.toBeInTheDocument();
  await vi.waitFor(() =>
    expect(server.threads.map((t) => t.id)).toEqual([a.thread.id, b.thread.id]),
  );
  expect(router.state.location.pathname).toBe(path);
});

it("groups running and settled subagents by chat and keeps applications separate", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8121", "Nordsee");
  const b = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8122", "Ostsee");
  const second = { ...threadWithHistory("Second", 1), projectId: a.project.id };
  const history = threadWithHistory("Researcher", 1);
  const running = {
    ...history,
    runs: history.runs.map((run) => ({ ...run, status: "running" as const, completedAt: null })),
    projectId: a.project.id,
    providerSubagentOf: second.id,
  };
  const agent = {
    ...threadWithHistory("Inspector", 1),
    projectId: a.project.id,
    providerSubagentOf: second.id,
    olderSettled: true as const,
  };
  const other = { ...threadWithHistory("Private", 1), projectId: b.project.id };
  await using _server = installFakeServer([a.thread, b.thread, second, running, agent, other], {
    acceptCommands: true,
    extraProjects: [a.project, b.project],
    applications: [a.application, b.application],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/threads/" + a.thread.id] }));
  await router.load();
  // AppRoot owns the router for application switching.
  await using screen = await render(<AppRoot router={router} />, { router: false });
  const details = screen.getByRole("button", { name: "Toggle thread details panel" });
  await expect.element(details).toBeVisible();
  const dialog = page.getByRole("dialog", { name: "Thread details" });
  const agents = page.getByRole("group", { name: second.title, exact: true });
  const pane = page.getByTestId("side-thread-pane");
  await details.click();
  await dialog.getByRole("button", { name: "All chats and subagents", exact: true }).click();
  await revealClosedChats();
  const inspector = agents.getByRole("button", { name: /^Thread Inspector/ });
  await expect
    .element(agents.getByRole("button", { name: "More actions for Thread Inspector" }))
    .toBeVisible();
  await expect.element(inspector).toBeVisible();
  const group = page.getByRole("button", { name: /2 subagents in Thread Second/ });
  await group.click();
  await expect.element(inspector).not.toBeInTheDocument();
  await expect.element(group.getByText("Working")).toBeVisible();
  await group.click();
  const search = page.getByRole("searchbox", { name: "Search chats and subagents" });
  await expect.element(agents.getByText(running.title, { exact: true })).toBeVisible();
  await search.fill("Inspector");
  await expect.element(agents.getByText(running.title, { exact: true })).not.toBeInTheDocument();
  await expect.element(inspector).toBeVisible();
  await expect
    .element(
      page
        .getByRole("region", { name: "Chats", exact: true })
        .getByText(a.thread.title, { exact: true }),
    )
    .not.toBeInTheDocument();
  await inspector.click();
  await expect.element(pane.getByText("Runs on its own")).toBeVisible();
  await expect.element(pane.getByRole("heading", { name: agent.title })).toBeVisible();
  await expect.element(pane.getByText("Started in chat")).toBeVisible();
  await expect.element(pane.getByRole("heading", { name: "Task", exact: true })).toBeVisible();
  await expect.element(pane.getByRole("heading", { name: "Result", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Close .*Inspector/ }).click();
  await revealClosedChats();
  await expect.element(inspector).toBeVisible();
  await inspector.click();
  await expect.element(pane.getByText("Runs on its own")).toBeVisible();
  await pane.getByRole("button", { name: "Back to chat", exact: true }).click();
  await expect.element(pane).toHaveAttribute("data-side-chat-pane", second.id);
  expect(router.state.location.pathname).toBe("/threads/" + a.thread.id);
  await pane.getByRole("button", { name: /Subagents in this chat/ }).click();
  await pane.getByRole("button", { name: /Thread Inspector/ }).click();
  await expect.element(pane).toHaveAttribute("data-side-chat-pane", agent.id);
  await page.getByRole("button", { name: /Close Thread Second/ }).click();
  await details.click();
  await expect
    .element(
      dialog.getByRole("group", { name: second.title }).getByText(agent.title, { exact: true }),
    )
    .toBeVisible();
  await details.click();
  await act(() => router.navigate({ to: "/threads/$threadId", params: { threadId: b.thread.id } }));
  await expect.element(pane).not.toBeInTheDocument();
  await details.click();
  await revealClosedChats();
  await expect.element(dialog.getByText(other.title, { exact: true })).toBeVisible();
  await expect.element(dialog.getByText(a.thread.title, { exact: true })).not.toBeInTheDocument();
  await expect.element(dialog.getByText(agent.title, { exact: true })).not.toBeInTheDocument();
  await expect.element(dialog.getByText(running.title, { exact: true })).not.toBeInTheDocument();
  expect(
    dispatchedCommands().filter(
      (c) =>
        c.type === "thread.delete" || c.type === "message.dispatch" || c.type === "thread.fork",
    ),
  ).toEqual([]);
});

it("leaves a running application chat active when its tab closes and reopens", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8131", "Harbor");
  const history = threadWithHistory("Research", 1);
  const running = {
    ...history,
    projectId: a.project.id,
    runs: history.runs.map((run) => ({ ...run, status: "running" as const, completedAt: null })),
  };
  await using _server = installFakeServer([a.thread, running], {
    acceptCommands: true,
    extraProjects: [a.project],
    applications: [a.application],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const host = threadRef(a.thread.id);
  useRightPanelStore.getState().open(host, "application-chats");
  useRightPanelStore.getState().openThread(host, running.id);
  const router = getRouter(createMemoryHistory({ initialEntries: ["/threads/" + a.thread.id] }));
  await router.load();
  // AppRoot owns the router for the application.
  await using screen = await render(<AppRoot router={router} />, { router: false });
  const pane = page.getByTestId("side-thread-pane");
  await expect.element(pane).toBeVisible();
  await screen.getByRole("button", { name: "Close Thread Research", exact: true }).click();
  await expect.element(pane).not.toBeInTheDocument();
  const chats = page.getByRole("region", { name: "Chats", exact: true });
  await revealClosedChats();
  await expect.element(chats.getByRole("button", { name: /Research.*Working/ })).toBeVisible();
  await expect
    .element(chats.getByRole("button", { name: 'Delete chat "Thread Research"' }))
    .not.toBeInTheDocument();
  await chats.getByRole("button", { name: "More actions for Thread Research" }).click();
  await expect.element(page.getByRole("menuitem", { name: /Delete chat/ })).not.toBeInTheDocument();
  await page.getByRole("menuitem", { name: "Open chat" }).click();
  await expect.element(pane).toBeVisible();
  expect(
    dispatchedCommands().filter(
      (c) =>
        c.type === "thread.delete" ||
        c.type === "run.interrupt" ||
        c.type === "thread.stop" ||
        c.type === "provider-session.detach" ||
        c.type === "message.dispatch",
    ),
  ).toEqual([]);
});

it("keeps the application selected when deleting its original chat and then its last chat", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8141", "Coast");
  const b = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8142", "Ocean");
  const second = { ...threadWithHistory("SecondCoast", 1), projectId: a.project.id };
  await using server = installFakeServer([b.thread, a.thread, second], {
    acceptCommands: true,
    extraProjects: [b.project, a.project],
    applications: [b.application, a.application],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  // Deleting an existing conversation checks for provider sessions to detach.
  using _projection = answerRpc(ORCHESTRATION_V2_WS_METHODS.getThreadProjection, ({ threadId }) => {
    const thread = server.threads.find((entry) => entry.id === threadId);
    if (!thread) throw new Error("Missing test thread");
    return Effect.succeed(projectionOf(thread));
  });
  useRightPanelStore.getState().open(threadRef(a.thread.id), "application-chats");
  useRightPanelStore.getState().open(threadRef(second.id), "application-chats");
  const router = getRouter(createMemoryHistory({ initialEntries: ["/threads/" + a.thread.id] }));
  await router.load();
  // AppRoot owns the router for both deletions.
  await using _screen = await render(<AppRoot router={router} />, { router: false });
  await revealClosedChats();
  using confirmation = vi.spyOn(readLocalApi()!.dialogs, "confirm").mockResolvedValue(true);
  await deleteChat("Thread Coast");
  expect(confirmation).toHaveBeenCalledOnce();
  await vi.waitFor(() =>
    expect(dispatchedCommands().map((c) => c.type)).toContain("thread.delete"),
  );
  expect(server.threads.map((t) => t.id)).toEqual([b.thread.id, second.id]);
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/threads/" + second.id), {
    timeout: 4000,
  });
  await revealClosedChats();
  await deleteChat("Thread SecondCoast");
  await vi.waitFor(() => expect(router.state.location.pathname).toBe("/"));
  await expect
    .element(page.getByRole("main").getByText("Coast", { exact: true }).first())
    .toBeVisible();
  expect(server.threads.map((t) => t.id)).toEqual([b.thread.id]);
});

it("keeps an unsent first application draft separate when starting a chat from details", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8151", "Pier");
  await using _server = installFakeServer([], {
    acceptCommands: true,
    extraProjects: [a.project],
    applications: [a.application],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const draftId = DraftId.make("application-local-draft");
  const drafts = useComposerDraftStore.getState();
  drafts.setProjectDraftThreadId(projectRef(a.project.id), draftId, { threadId: a.thread.id });
  drafts.setPrompt(draftId, "Only in the original draft");
  const router = getRouter(createMemoryHistory({ initialEntries: ["/draft/" + draftId] }));
  await router.load();
  // AppRoot owns the router for the draft.
  await using screen = await render(<AppRoot router={router} />, { router: false });
  const details = screen.getByRole("button", { name: "Toggle thread details panel" });
  const dialog = page.getByRole("dialog", { name: "Thread details" });
  await details.click();
  await dialog.getByRole("button", { name: "New chat", exact: true }).click();
  const pane = page.getByTestId("side-thread-pane");
  await expect.element(pane.getByTestId("composer-editor")).toHaveTextContent("");
  expect(dispatchedCommands().filter((c) => c.type === "thread.create")).toHaveLength(1);
  expect(
    dispatchedCommands().some((c) => c.type === "thread.fork" || c.type === "message.dispatch"),
  ).toBe(false);
  await details.click();
  await revealClosedChats();
  await dialog
    .getByRole("button", { name: /^Draft.*Unsent draft.*Only in the original draft/ })
    .click();
  await expect.element(pane).not.toBeInTheDocument();
  await expect
    .element(page.getByTestId("composer-editor"))
    .toHaveTextContent("Only in the original draft");
  expect(router.state.location.pathname).toBe("/draft/" + draftId);
  await details.click();
  const local = dialog.getByRole("button", {
    name: /^Draft.*Unsent draft.*Only in the original draft/,
  });
  await expect.element(local).toHaveAttribute("aria-current", "true");
  await local.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Close tab", exact: true }).click();
  await revealClosedChats();
  await expect
    .element(
      dialog.getByRole("button", { name: /^Draft.*Unsent draft.*Only in the original draft$/ }),
    )
    .toBeVisible();
  await dialog
    .getByRole("button", { name: /^Draft.*Unsent draft.*Only in the original draft$/ })
    .click();
  await expect
    .element(page.getByTestId("composer-editor"))
    .toHaveTextContent("Only in the original draft");
});

it("lists every open application tab in order and manages drafts from the row menu", async () => {
  using _drafts = isolatedDrafts();
  using _style = await installStyles();
  const a = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8161", "Delta");
  const b = applicationFixture("e32b122e-5d1b-4258-afbc-20a3652d8162", "Lake");
  const root = threadRef(a.thread.id);
  const others = ["Alpha", "Beta", "Gamma", "Older", "Empty"].map((id) => ({
    ...threadWithHistory(id, id === "Empty" ? 0 : 1),
    title: id === "Empty" ? "New thread" : id,
    projectId: a.project.id,
    ...(id === "Older" ? { olderSettled: true as const } : {}),
  }));
  const closed = { ...threadWithHistory("Closed", 1), projectId: a.project.id };
  await using _server = installFakeServer([closed, a.thread, b.thread, ...others], {
    acceptCommands: true,
    extraProjects: [a.project, b.project],
    applications: [a.application, b.application],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const panels = useRightPanelStore.getState();
  panels.open(root, "assistant");
  for (const chat of others) panels.openThread(root, chat.id);
  const prompt = threadRef(ThreadId.make("Beta"));
  useComposerDraftStore.getState().setPrompt(prompt, "My pending reply\nSecond line");
  const router = getRouter(createMemoryHistory({ initialEntries: ["/threads/" + a.thread.id] }));
  await router.load();
  // AppRoot owns the router for the application.
  await using screen = await render(<AppRoot router={router} />, { router: false });
  const details = screen.getByRole("button", { name: "Toggle thread details panel" });
  await details.click();
  const dialog = page.getByRole("dialog", { name: "Thread details" });
  const chats = dialog.getByRole("region", { name: "Chats", exact: true });
  await expect.element(chats.getByText("Older", { exact: true })).toBeVisible();
  await expect.element(dialog.getByRole("region", { name: "Workspace" })).not.toBeInTheDocument();
  await expect.element(dialog.getByText(b.thread.title, { exact: true })).not.toBeInTheDocument();
  const order = Array.from(chats.element().querySelectorAll("button[title]")).map((node) =>
    node.getAttribute("title"),
  );
  expect(order).toEqual([a.thread.title, "Alpha", "Beta", "Gamma", "Older", "Draft"]);
  const empty = chats.getByRole("button", { name: "Draft", exact: true });
  await expect.element(empty).toHaveAttribute("aria-current", "true");
  await expect.element(empty.getByRole("img", { name: "Unsent draft" })).not.toBeInTheDocument();
  const beta = chats.getByRole("button", { name: /^Beta.*Unsent draft.*My pending reply/ });
  await expect.element(beta.getByRole("img", { name: "Unsent draft" })).toBeVisible();
  await expect.element(chats.getByText("Second line")).not.toBeInTheDocument();
  await beta.click({ button: "right" });
  await expect.element(page.getByRole("menuitem", { name: "Switch to tab" })).toBeVisible();
  await expect.element(page.getByText("Show in thread details")).not.toBeInTheDocument();
  await page.getByRole("menuitem", { name: "Close tab", exact: true }).click();
  await expect
    .element(page.getByRole("button", { name: "Close Beta", exact: true }))
    .not.toBeInTheDocument();
  expect(useComposerDraftStore.getState().getComposerDraft(prompt)?.prompt).toBe(
    "My pending reply\nSecond line",
  );
  await revealClosedChats();
  await expect.element(chats.getByText(closed.title, { exact: true })).toBeVisible();
  await expect
    .element(chats.getByRole("button", { name: /^Beta.*Unsent draft.*My pending reply/ }))
    .toBeVisible();
  await chats.getByRole("button", { name: "All chats and subagents", exact: true }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  const list = page.getByRole("region", { name: "Chats", exact: true });
  await revealClosedChats();
  await expect
    .element(list.getByRole("button", { name: /^Beta.*Unsent draft.*My pending reply/ }))
    .toBeVisible();
  const search = page.getByRole("searchbox", { name: "Search chats and subagents" });
  await search.fill("Second line");
  await expect.element(list.getByText("Beta", { exact: true })).toBeVisible();
  await expect.element(list.getByText("Alpha", { exact: true })).not.toBeInTheDocument();
  await search.fill("");
  await list.getByRole("button", { name: "More actions for Gamma" }).click();
  await page.getByRole("menuitem", { name: "Pin", exact: true }).click();
  await vi.waitFor(() =>
    expect(dispatchedCommands()).toContainEqual(
      expect.objectContaining({ type: "thread.pin", threadId: "Gamma" }),
    ),
  );
  await list.getByRole("button", { name: "More actions for Alpha" }).click();
  await page.getByRole("menuitem", { name: "Rename chat" }).click();
  const rename = page.getByRole("dialog", { name: "Rename chat" });
  await rename.getByRole("textbox", { name: "Chat name" }).fill("Documents");
  await rename.getByRole("button", { name: "Save", exact: true }).click();
  await expect.element(rename).not.toBeInTheDocument();
  expect(dispatchedCommands()).toContainEqual(
    expect.objectContaining({
      type: "thread.metadata.update",
      threadId: "Alpha",
      title: "Documents",
    }),
  );
  await list.getByRole("button", { name: "More actions for Beta" }).click();
  await expect.element(page.getByRole("menuitem", { name: "Close tab" })).not.toBeInTheDocument();
  await page.getByRole("menuitem", { name: "Open chat", exact: true }).click();
  await expect
    .element(page.getByTestId("side-thread-pane").getByTestId("composer-editor"))
    .toBeVisible();
  await expect.element(page.getByRole("button", { name: "Close Beta", exact: true })).toBeVisible();
  expect(
    dispatchedCommands().filter(
      (c) =>
        c.type === "thread.delete" || c.type === "thread.stop" || c.type === "message.dispatch",
    ),
  ).toEqual([]);
});
