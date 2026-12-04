import { ProjectId, ProviderInstanceId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import { projectRef, threadRef } from "@t3tools/client-runtime/single-server/references";
import { afterEach, expect, it, vi } from "vite-plus/test";

vi.mock("./modelSelection", () => ({
  readInstanceCustomModels: () => [],
  resolveAppModelSelection: () => null,
  resolveAppModelSelectionForInstance: () => null,
}));
vi.mock("./providerModels", () => ({ getDefaultServerModel: () => null }));
vi.mock("./components/chat/draftHeroTransition", () => ({
  waitForDraftHeroTransition: () => Promise.resolve(),
}));
vi.mock("./lib/attachmentUploadQueue", () => ({ releaseDraftAttachments: vi.fn() }));
vi.mock("./components/chat/preparingComposerImages", () => ({
  countPreparingComposerImages: () => 0,
  cancelPreparingComposerImages: vi.fn(),
  movePreparingComposerImagesToThread: vi.fn(),
}));

function setupStorage() {
  vi.resetModules();
  vi.useFakeTimers();
  const values = new Map([
    [
      "t3code:composer-drafts:v1",
      '{"version":9,"state":{"draftsByThreadKey":{"old:thread":{"prompt":"do not import"}}}}',
    ],
    ["codething:renderer-state:v1", '{"projectOrder":["old"]}'],
  ]);
  const storage = {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      values.delete(key);
    }),
  };
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", {
    localStorage: storage,
    addEventListener: vi.fn(),
    location: { hostname: "paperkite.test" },
  });
  return { values, storage };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("starts fresh, persists debounced raw thread keys, and never touches old namespaces", async () => {
  const { values, storage } = setupStorage();
  const { useComposerDraftStore, COMPOSER_DRAFT_STORAGE_KEY } =
    await import("./composerDraftStore");
  const { persistState, useUiStateStore } = await import("./uiStateStore");
  const store = useComposerDraftStore.getState();
  expect(store.draftsByThreadKey).toEqual({});
  store.setPrompt(threadRef(ThreadId.make("real:thread:one")), "new prompt");
  expect(values.has("paperkite:single-server-v2:composer-drafts:v1")).toBe(false);
  await vi.advanceTimersByTimeAsync(300);
  expect(COMPOSER_DRAFT_STORAGE_KEY).toBe("paperkite:single-server-v2:composer-drafts:v1");
  const persisted = JSON.parse(values.get(COMPOSER_DRAFT_STORAGE_KEY)!);
  expect(Object.keys(persisted.state.draftsByThreadKey)).toEqual(["real:thread:one"]);
  expect(persisted.state.draftsByThreadKey["real:thread:one"].prompt).toBe("new prompt");
  persistState(useUiStateStore.getState());
  expect(values.has("paperkite:single-server-v2:ui-state:v1")).toBe(true);
  expect(values.get("codething:renderer-state:v1")).toBe('{"projectOrder":["old"]}');
  expect(storage.removeItem).not.toHaveBeenCalled();
  expect(storage.getItem.mock.calls.flat()).not.toContain("t3code:composer-drafts:v1");
  expect(
    [...storage.getItem.mock.calls, ...storage.setItem.mock.calls].every(([key]) =>
      key.startsWith("paperkite:single-server-v2:"),
    ),
  ).toBe(true);
});

it("keeps project association, sticky options, queued edits, failed sends and promotion content", async () => {
  setupStorage();
  const {
    DraftId,
    useComposerDraftStore,
    queuedRunEditDraftId,
    restoreFailedDraftThread,
    finalizePromotedDraftThreadByRef,
    readComposerDraftPrompt,
  } = await import("./composerDraftStore");
  const store = useComposerDraftStore.getState();
  const draft = DraftId.make("draft:one");
  const project = projectRef(ProjectId.make("project:one"));
  const reserved = ThreadId.make("reserved:one");
  const destination = threadRef(ThreadId.make("real:one"));
  const instanceId = ProviderInstanceId.make("codex");
  store.setProjectDraftThreadId(project, draft, { threadId: reserved });
  store.setPrompt(draft, "do not lose this send");
  store.setStickyModelSelection({
    instanceId,
    model: "gpt-5",
    options: [{ id: "reasoningEffort", value: "high" }],
  });
  store.applyStickyState(draft);
  const upload = {
    type: "file" as const,
    id: "file:one",
    name: "report.pdf",
    mimeType: "application/pdf",
    sizeBytes: 7,
    file: null,
    uploadedAttachmentId: "attachment:one",
  };
  store.addFiles(draft, [upload], { appendReference: false });
  store.markDraftThreadPromoting(draft, destination);
  const beforeFailure = useComposerDraftStore.getState().getDraftSession(draft)!;
  restoreFailedDraftThread(draft, beforeFailure, reserved);
  expect(useComposerDraftStore.getState().getDraftSession(draft)?.promotedTo).toBeNull();
  expect(store.getDraftSessionByProjectRef(project)?.draftId).toBe(draft);
  expect(store.getComposerDraft(draft)?.files[0]?.uploadedAttachmentId).toBe("attachment:one");
  const queued = queuedRunEditDraftId(destination, "run:one/two");
  expect(queued).toBe("queued-edit:real:one:run%3Aone%2Ftwo");
  store.setPrompt(queued, "queued edit stays separate");
  store.markDraftThreadPromoting(draft, destination);
  finalizePromotedDraftThreadByRef(destination);
  expect(store.getDraftSession(draft)).toBeNull();
  expect(readComposerDraftPrompt(draft)).toBe("do not lose this send");
  expect(store.getComposerDraft(destination)?.files[0]?.uploadedAttachmentId).toBe(
    "attachment:one",
  );
  expect(store.getComposerDraft(queued)?.prompt).toBe("queued edit stays separate");
  expect(
    useComposerDraftStore.getState().stickyModelSelectionByProvider[instanceId]?.options,
  ).toEqual([{ id: "reasoningEffort", value: "high" }]);
});

it("returns cancelled question answers and their attachments to the actual thread draft", async () => {
  setupStorage();
  const { useComposerDraftStore } = await import("./composerDraftStore");
  const { questionAttachmentDraftId, usePendingUserInputAnswers } =
    await import("./questionAttachments");
  const { announceThreadRequestsResolved, userInputDraftKey } =
    await import("@t3tools/client-runtime/single-server/state/thread-requests");
  const thread = ThreadId.make("thread:one");
  const request = RuntimeRequestId.make("request-1");
  const draft = questionAttachmentDraftId(thread, request, "q1");
  expect(draft).toBe("question-%22thread%3Aone%22-%5B%22request-1%22%2C%22q1%22%5D");
  usePendingUserInputAnswers.setState({
    [userInputDraftKey(thread, request)]: { q1: { customAnswer: "Please keep this answer" } },
  });
  useComposerDraftStore.getState().addFiles(
    draft,
    [
      {
        type: "file",
        id: "report",
        name: "report.pdf",
        mimeType: "application/pdf",
        sizeBytes: 3,
        file: null,
        uploadedAttachmentId: "uploaded-report",
      },
    ],
    { appendReference: false },
  );
  announceThreadRequestsResolved(thread)([{ id: request, status: "cancelled" }]);
  const restored = useComposerDraftStore.getState().getComposerDraft(threadRef(thread));
  expect(restored?.prompt).toContain("Please keep this answer");
  expect(restored?.files[0]?.uploadedAttachmentId).toBe("uploaded-report");
  expect(useComposerDraftStore.getState().getComposerDraft(draft)).toBeNull();
  expect(usePendingUserInputAnswers.getState()).toEqual({});
});

it("copies selected context with the ID-free v2 clipboard contract", async () => {
  setupStorage();
  const { threadContextRecord, formatComposerContextReference } =
    await import("@t3tools/shared/single-server/composerContextReferences");
  const { decodeComposerContextFragment } =
    await import("@t3tools/shared/single-server/composerContextClipboard");
  const { selectedMessageContextFragment } = await import("./lib/composerContextRecords");
  const { MessageId } = await import("@t3tools/contracts");
  const record = threadContextRecord(threadRef(ThreadId.make("referenced:thread")), "Reference");
  const fragment = selectedMessageContextFragment({
    markdown: formatComposerContextReference(record),
    records: [record],
    threadId: ThreadId.make("source:thread"),
    messageId: MessageId.make("message:one"),
  });
  expect(decodeComposerContextFragment(fragment)).toEqual({
    version: 2,
    source: { threadId: "source:thread", messageId: "message:one" },
    records: [record],
  });
  expect(fragment).not.toContain("environmentId");
});

it("hydrates uploaded files and image bytes in the new format and preserves uploads across draft moves", async () => {
  const { values } = setupStorage();
  const { DraftId, useComposerDraftStore, partializeComposerDraftStoreState } =
    await import("./composerDraftStore");
  const store = useComposerDraftStore.getState();
  const source = DraftId.make("question:attachment");
  const target = threadRef(ThreadId.make("thread:target"));
  store.setPrompt(source, "answer");
  store.addFiles(
    source,
    [
      {
        type: "file",
        id: "report",
        name: "report.pdf",
        mimeType: "application/pdf",
        sizeBytes: 3,
        file: null,
        uploadedAttachmentId: "uploaded-report",
      },
    ],
    { appendReference: false },
  );
  store.moveComposerContent(source, target);
  expect(store.getComposerDraft(source)).toBeNull();
  expect(store.getComposerDraft(target)?.files[0]?.uploadedAttachmentId).toBe("uploaded-report");
  const saved = partializeComposerDraftStoreState(useComposerDraftStore.getState());
  expect(saved.draftsByThreadKey["thread:target"]?.files).toEqual([
    {
      id: "report",
      name: "report.pdf",
      mimeType: "application/pdf",
      sizeBytes: 3,
      attachmentId: "uploaded-report",
    },
  ]);
  values.set(
    "paperkite:single-server-v2:composer-drafts:v1",
    JSON.stringify({
      version: 1,
      state: {
        ...saved,
        draftsByThreadKey: {
          ...saved.draftsByThreadKey,
          "thread:image": {
            prompt: "",
            attachments: [
              {
                id: "image",
                name: "one.png",
                mimeType: "image/png",
                sizeBytes: 3,
                dataUrl: "data:image/png;base64,AQID",
              },
            ],
          },
        },
      },
    }),
  );
  await useComposerDraftStore.persist.rehydrate();
  expect(store.getComposerDraft(target)?.files[0]).toMatchObject({
    file: null,
    uploadedAttachmentId: "uploaded-report",
  });
  const image = store.getComposerDraft(threadRef(ThreadId.make("thread:image")))?.images[0];
  expect([...new Uint8Array(await image!.file.arrayBuffer())]).toEqual([1, 2, 3]);
});
