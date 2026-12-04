import {
  ChatAttachmentId,
  ComposerContextId,
  MessageId,
  ProviderInstanceId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/single-server";
import { threadContextRecord } from "@t3tools/shared/single-server/composerContextReferences";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import {
  DraftId,
  useComposerDraftStore,
  type ComposerFileAttachment,
  type ComposerImageAttachment,
} from "../../composerDraftStore";
import { readAttachmentUpload, useAttachmentUploadStore } from "../../lib/attachmentUploadQueue";
import { responseContextRecord } from "../../lib/composerContextRecords";
import { formatInlineContextReference } from "../../lib/composerContextReferences";
import {
  matchRestorableQueuedAttachment,
  prepareQueuedEditAttachments,
  recoverQueuedMessageEdit,
} from "./queuedMessageEdit";

const threadTarget = { threadId: ThreadId.make("thread:edit") };
const editTarget = DraftId.make("queued-edit:test");
const originalModelSelection = {
  instanceId: ProviderInstanceId.make("codex"),
  model: "original-model",
};
const changedModelSelection = { ...originalModelSelection, model: "changed-model" };
const originalMessage = {
  editTarget,
  threadTarget,
  originalText: "Original message",
  originalReplyTo: null,
};
const reply = responseContextRecord({
  citation: {
    version: 2,
    threadId: ThreadId.make("thread:edit"),
    messageId: MessageId.make("message:answer"),
    text: "Done.",
    start: 0,
    end: 5,
    prefix: "",
    suffix: "",
  },
  itemId: TurnItemId.make("item:answer"),
  subagents: [],
});
const file: ComposerFileAttachment = {
  type: "file",
  id: "file:report",
  name: "report.pdf",
  mimeType: "application/pdf",
  sizeBytes: 6,
  file: new File(["report"], "report.pdf", { type: "application/pdf" }),
};
const image: ComposerImageAttachment = {
  type: "image",
  id: "image:screen",
  name: "screen.png",
  mimeType: "image/png",
  sizeBytes: 5,
  file: new File(["image"], "screen.png", { type: "image/png" }),
  previewUrl: "blob:screen",
};
const uploadedFile = {
  type: "file" as const,
  id: "upload:report",
  name: file.name,
  mimeType: file.mimeType,
  sizeBytes: file.sizeBytes,
};

describe("queued message file edits", () => {
  beforeEach(() => {
    useComposerDraftStore.setState({ draftsByThreadKey: {}, draftThreadsByThreadKey: {} });
  });

  it.each([
    { images: [], label: "file-only" },
    { images: [image], label: "mixed" },
  ])("preserves a generic file in a $label save", async ({ images }) => {
    const attachments = await prepareQueuedEditAttachments({
      existingAttachments: [],
      images,
      files: [file],
      uploadFiles: async () => [uploadedFile],
      readImage: async () => "data:image/png;base64,aW1hZ2U=",
    });
    expect(attachments.at(-1)).toEqual(uploadedFile);
    expect(attachments.length).toBe(images.length + 1);
    if (images.length > 0)
      expect(attachments[0]).toMatchObject({
        type: "image",
        dataUrl: "data:image/png;base64,aW1hZ2U=",
      });
  });

  it("fails a save instead of dropping a file whose upload is missing", async () => {
    await expect(
      prepareQueuedEditAttachments({
        existingAttachments: [],
        images: [image],
        files: [file],
        uploadFiles: async () => [],
        readImage: async () => "image",
      }),
    ).rejects.toThrow("Retry or remove");
  });

  it("keeps local files and current-server uploaded files when another client starts the queued run", () => {
    const store = useComposerDraftStore.getState();
    store.setPrompt(editTarget, "Original message");
    const uploadedOnly: ComposerFileAttachment = {
      ...uploadedFile,
      id: "file:uploaded",
      name: "uploaded.pdf",
      file: null,
      uploadedAttachmentId: "upload:uploaded",
    };
    store.addFiles(editTarget, [file, uploadedOnly]);
    expect(recoverQueuedMessageEdit(originalMessage)).toBe("kept");
    expect(store.getComposerDraft(threadTarget)?.prompt).toBe("Original message");
    expect(store.getComposerDraft(threadTarget)?.files).toEqual([file, uploadedOnly]);
    expect(store.getComposerDraft(editTarget)).toBeNull();
  });

  it("keeps the mentions and reply of a kept edit in the thread draft", () => {
    const store = useComposerDraftStore.getState();
    store.setPrompt(editTarget, "Edited message");
    const thread = threadContextRecord({ threadId: ThreadId.make("thread:other") }, "Other");
    store.addThreadContexts(editTarget, [thread]);
    store.setReplyTo(editTarget, reply);
    const editedPrompt = store.getComposerDraft(editTarget)!.prompt;
    expect(recoverQueuedMessageEdit(originalMessage)).toBe("kept");
    expect(store.getComposerDraft(editTarget)).toBeNull();
    expect(store.getComposerDraft(threadTarget)).toMatchObject({
      prompt: editedPrompt,
      threadContexts: [thread],
      replyTo: reply,
    });
  });

  it.each([
    {
      edit: "changed model",
      originalReplyTo: null,
      replyTo: null,
      modelSelection: changedModelSelection,
      result: "kept",
    },
    {
      edit: "unchanged model",
      originalReplyTo: null,
      replyTo: null,
      modelSelection: originalModelSelection,
      result: "clean",
    },
    {
      edit: "added reply",
      originalReplyTo: null,
      replyTo: reply,
      originalText: "",
      result: "kept",
    },
    { edit: "removed reply", originalReplyTo: reply, replyTo: null, result: "kept" },
    {
      edit: "unchanged reply",
      originalReplyTo: reply,
      replyTo: structuredClone(reply),
      result: "clean",
    },
  ])(
    "reports $result for a queued edit with $edit",
    ({ originalReplyTo, replyTo, originalText = "Original message", modelSelection, result }) => {
      const store = useComposerDraftStore.getState();
      store.setPrompt(editTarget, originalText);
      store.setReplyTo(editTarget, replyTo);
      if (modelSelection) store.setModelSelection(editTarget, modelSelection, { explicit: true });
      expect(
        recoverQueuedMessageEdit({
          editTarget,
          threadTarget,
          originalText,
          originalReplyTo,
          originalModelSelection,
        }),
      ).toBe(result);
      if (result === "kept" && modelSelection) {
        expect(
          store.getComposerDraft(threadTarget)?.modelSelectionByProvider[modelSelection.instanceId],
        ).toEqual(modelSelection);
      }
      expect(store.getComposerDraft(editTarget)).toBeNull();
      expect(store.getComposerDraft(threadTarget)).toEqual(
        result === "kept" ? expect.objectContaining({ prompt: originalText, replyTo }) : null,
      );
    },
  );

  it("reports a removed queued attachment as an edit when the run leaves", () => {
    const store = useComposerDraftStore.getState();
    store.setPrompt(editTarget, "Original message");
    expect(
      recoverQueuedMessageEdit({
        ...originalMessage,
        removedExistingAttachment: true,
      }),
    ).toBe("kept");
    expect(store.getComposerDraft(threadTarget)?.prompt).toBe("Original message");
    store.clearComposerContent(threadTarget);
    // An attachment-only message leaves nothing to put back in the composer.
    expect(
      recoverQueuedMessageEdit({
        ...originalMessage,
        originalText: "",
        removedExistingAttachment: true,
      }),
    ).toBe("discarded");
    expect(store.getComposerDraft(threadTarget)).toBeNull();
  });

  it("strips existing queued attachment references when recovering an edit into the thread draft", () => {
    const store = useComposerDraftStore.getState();
    const chip = formatInlineContextReference({
      kind: "image",
      contextId: "image_queued-1",
      label: "image.png",
    });
    store.setPrompt(editTarget, `Check ${chip} closely`);
    expect(
      recoverQueuedMessageEdit({
        ...originalMessage,
        originalText: `Check ${chip}`,
        existingAttachmentContextIds: ["image_queued-1"],
      }),
    ).toBe("kept");
    expect(store.getComposerDraft(threadTarget)?.prompt).toBe("Check closely");
    expect(store.getComposerDraft(editTarget)).toBeNull();

    store.clearComposerContent(threadTarget);
    store.setPrompt(editTarget, chip);
    expect(
      recoverQueuedMessageEdit({
        ...originalMessage,
        originalText: `${chip} note`,
        existingAttachmentContextIds: ["image_queued-1"],
      }),
    ).toBe("discarded");
    expect(store.getComposerDraft(threadTarget)).toBeNull();
  });

  it("matches a removed queued attachment only by its current-server payload", () => {
    const fileId = ChatAttachmentId.make("server-file-1");
    const contextId = ComposerContextId.make("file_local-1");
    const removedAttachment = {
      type: "file" as const,
      id: fileId,
      name: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 12,
    };
    const record = {
      version: 1 as const,
      kind: "file" as const,
      contextId,
      label: "notes.txt",
      attachmentId: fileId,
      name: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 12,
    };

    expect(
      matchRestorableQueuedAttachment({
        record,
        removedQueuedAttachments: [{ attachment: removedAttachment, contextIds: [contextId] }],
      }),
    ).toEqual({ attachment: removedAttachment, contextId });

    for (const changedRecord of [
      { ...record, sizeBytes: 13 },
      { ...record, name: "other.txt" },
      { ...record, mimeType: "application/pdf" },
      { ...record, attachmentId: ChatAttachmentId.make("different-file") },
      { ...record, kind: "image" as const },
    ]) {
      expect(
        matchRestorableQueuedAttachment({
          record: changedRecord,
          removedQueuedAttachments: [{ attachment: removedAttachment, contextIds: [contextId] }],
        }),
      ).toBeNull();
    }
    const firstAlias = ComposerContextId.make("file_first-alias");
    const removedQueuedAttachments = [
      { attachment: removedAttachment, contextIds: [firstAlias, contextId] },
    ];
    const before = structuredClone(removedQueuedAttachments);
    expect(matchRestorableQueuedAttachment({ record, removedQueuedAttachments })).toEqual({
      attachment: removedAttachment,
      contextId,
    });
    expect(
      matchRestorableQueuedAttachment({
        record: { ...record, contextId: ComposerContextId.make("file_remapped") },
        removedQueuedAttachments,
      }),
    ).toEqual({ attachment: removedAttachment, contextId: firstAlias });
    expect(
      matchRestorableQueuedAttachment({
        record,
        removedQueuedAttachments: [{ attachment: removedAttachment, contextIds: [] }],
      }),
    ).toBeNull();
    expect(removedQueuedAttachments).toEqual(before);
  });

  it("preserves existing attachment order and does not publish a partial save after upload failure", async () => {
    const existing = { ...uploadedFile, id: "upload:existing" };
    const result = await prepareQueuedEditAttachments({
      existingAttachments: [existing],
      images: [image],
      files: [file],
      uploadFiles: async () => [uploadedFile],
      readImage: async () => "data:image/png;base64,aW1hZ2U=",
    });
    expect(result.map(({ id }) => id)).toEqual([
      "upload:existing",
      "image:screen",
      "upload:report",
    ]);
    const uploadError = new Error("Upload failed");
    await expect(
      prepareQueuedEditAttachments({
        existingAttachments: [existing],
        images: [image],
        files: [file],
        uploadFiles: async () => {
          throw uploadError;
        },
        readImage: async () => "image",
      }),
    ).rejects.toBe(uploadError);
    expect(existing).toEqual({ ...uploadedFile, id: "upload:existing" });
  });

  it("does not overwrite a separate draft when the queued run leaves", () => {
    const store = useComposerDraftStore.getState();
    store.setPrompt(threadTarget, "Separate draft");
    store.addFiles(editTarget, [file]);
    useAttachmentUploadStore.setState({
      uploadsByImageId: {
        [file.id]: { status: "ready", attachmentId: uploadedFile.id },
      },
    });
    expect(recoverQueuedMessageEdit({ ...originalMessage, originalText: "" })).toBe("discarded");
    expect(store.getComposerDraft(threadTarget)?.prompt).toBe("Separate draft");
    expect(store.getComposerDraft(editTarget)).toBeNull();
    expect(readAttachmentUpload(file.id)).toBeUndefined();
  });
});
