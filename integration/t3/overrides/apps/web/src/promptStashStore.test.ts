import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { ComposerContextId, MessageId, ThreadId, TurnItemId } from "@t3tools/contracts";
import {
  collectAssistantCitations,
  serializeAssistantCitation,
} from "@t3tools/shared/single-server/assistantCitations";

import { removeLocalStorageItem } from "./hooks/useLocalStorage";
import { createMemoryStorage } from "./lib/storage";

import {
  MAX_STASH_ENTRIES,
  PROMPT_STASH_STORAGE_KEY,
  MAX_STASH_ENTRY_ATTACHMENT_CHARS,
  partitionStashAttachments,
  usePromptStashStore,
  writePromptStashStorageForTest,
  type PromptStashEntry,
} from "./promptStashStore";

function makeEntry(input: {
  id: string;
  prompt?: string;
  attachmentChars?: number;
}): PromptStashEntry {
  return {
    id: input.id,
    createdAt: "2026-07-24T12:00:00.000Z",
    prompt: input.prompt ?? `prompt ${input.id}`,
    attachments:
      input.attachmentChars !== undefined
        ? [
            {
              id: `${input.id}-img`,
              name: "shot.png",
              mimeType: "image/png",
              sizeBytes: input.attachmentChars,
              dataUrl: "x".repeat(input.attachmentChars),
            },
          ]
        : [],
    droppedImageNames: [],
  };
}

function resetPromptStashStore() {
  usePromptStashStore.setState({ entries: [] });
  writePromptStashStorageForTest("");
  removeLocalStorageItem(PROMPT_STASH_STORAGE_KEY);
}

describe("partitionStashAttachments", () => {
  it("keeps attachments within the budget and reports dropped names in order", () => {
    const small = {
      id: "a",
      name: "small.png",
      mimeType: "image/png",
      sizeBytes: 10,
      dataUrl: "x".repeat(10),
    };
    const huge = {
      id: "b",
      name: "huge.png",
      mimeType: "image/png",
      sizeBytes: MAX_STASH_ENTRY_ATTACHMENT_CHARS,
      dataUrl: "x".repeat(MAX_STASH_ENTRY_ATTACHMENT_CHARS),
    };
    const alsoSmall = {
      id: "c",
      name: "also-small.png",
      mimeType: "image/png",
      sizeBytes: 10,
      dataUrl: "x".repeat(10),
    };
    const { kept, droppedNames } = partitionStashAttachments([small, huge, alsoSmall]);
    expect(kept.map((attachment) => attachment.id)).toEqual(["a", "c"]);
    expect(droppedNames).toEqual(["huge.png"]);
  });
});

describe("promptStashStore", () => {
  it("opens only its fresh namespace and never reads or removes old stash entries", async () => {
    const oldKeys = ["t3code:prompt-stash:v1", "t3code:prompt-stash:v2"];
    const oldState = JSON.stringify({
      version: 2,
      state: { entries: [makeEntry({ id: "old-sentinel" })] },
    });
    const values = new Map(oldKeys.map((key) => [key, oldState]));
    const storage = {
      getItem: vi.fn((key: string) => {
        if (oldKeys.includes(key)) throw new Error("Old stash was read");
        return values.get(key) ?? null;
      }),
      setItem: vi.fn((key: string, value: string) => {
        values.set(key, value);
      }),
      removeItem: vi.fn((key: string) => {
        values.delete(key);
      }),
    };
    vi.stubGlobal("localStorage", storage);
    vi.resetModules();
    try {
      const fresh = await import("./promptStashStore");
      expect(fresh.usePromptStashStore.getState().entries).toEqual([]);
      expect(fresh.PROMPT_STASH_STORAGE_KEY).toBe("paperkite:single-server-v2:prompt-stash:v1");
      expect(
        fresh.usePromptStashStore.getState().stashEntry(makeEntry({ id: "fresh" })),
      ).toMatchObject({ written: true, durable: true });
      expect(
        JSON.parse(values.get(fresh.PROMPT_STASH_STORAGE_KEY)!).state.entries.map(
          (entry: PromptStashEntry) => entry.id,
        ),
      ).toEqual(["fresh"]);
      expect(storage.getItem.mock.calls.some(([key]) => oldKeys.includes(key))).toBe(false);
      expect(
        storage.setItem.mock.calls.every(([key]) => key === fresh.PROMPT_STASH_STORAGE_KEY),
      ).toBe(true);
      expect(storage.removeItem).not.toHaveBeenCalled();
      expect(oldKeys.map((key) => values.get(key))).toEqual([oldState, oldState]);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it("does not import entries from an unsupported envelope version in the new namespace", () => {
    writePromptStashStorageForTest(
      JSON.stringify({ version: 99, state: { entries: [makeEntry({ id: "unsupported" })] } }),
    );
    expect(usePromptStashStore.getState().entries).toEqual([]);
  });
  beforeEach(() => {
    resetPromptStashStore();
  });

  afterEach(() => {
    resetPromptStashStore();
  });

  it("restores citations and bound comments from a persisted stash", () => {
    const citation = {
      version: 2 as const,
      threadId: ThreadId.make("source-thread"),
      messageId: MessageId.make("source-message"),
      text: "A quote to revisit later.",
      comment: "Revisit this tomorrow.\nCheck whether the example still applies.",
      start: 0,
      end: 24,
      prefix: "",
      suffix: " Next.",
    };
    const prompt = `Revisit ${serializeAssistantCitation(citation)}`;
    writePromptStashStorageForTest(
      JSON.stringify({
        version: 1,
        state: { entries: [makeEntry({ id: "citation-stash", prompt })] },
      }),
    );
    const restored = usePromptStashStore.getState().takeEntry("citation-stash").entry;
    expect(restored?.prompt).toBe(prompt);
    expect(
      collectAssistantCitations(restored?.prompt ?? "").map((entry) => entry.citation),
    ).toEqual([citation]);
    expect(usePromptStashStore.getState().takeEntry("citation-stash").entry).toBeNull();
  });

  it("evicts the oldest entry past the cap and returns it", () => {
    const store = usePromptStashStore.getState();
    for (let index = 0; index < MAX_STASH_ENTRIES; index += 1) {
      expect(store.stashEntry(makeEntry({ id: `entry-${index}` })).evicted).toBeNull();
    }
    const { evicted } = store.stashEntry(makeEntry({ id: "overflow" }));
    expect(evicted?.id).toBe("entry-0");
    const entries = usePromptStashStore.getState().entries;
    expect(entries).toHaveLength(MAX_STASH_ENTRIES);
    expect(entries[0]?.id).toBe("overflow");
  });

  // regression: #4787 stashed prompts were lost when switching providers
  it("distinguishes a memory-only write (written, not durable) from a failed one", () => {
    const store = usePromptStashStore.getState();
    const result = store.stashEntry(makeEntry({ id: "memory-only" }));
    expect(result.written).toBe(true);
    expect(result.durable).toBe(false);
    expect(usePromptStashStore.getState().entries.map((entry) => entry.id)).toEqual([
      "memory-only",
    ]);
  });

  it("takeEntry returns images and drop metadata finalized after a menu snapshot", () => {
    const store = usePromptStashStore.getState();
    store.stashEntry({ ...makeEntry({ id: "pending-restore" }), pendingImageCount: 1 });
    const menuSnapshot = usePromptStashStore.getState().entries[0];
    expect(menuSnapshot?.attachments).toEqual([]);
    store.stashEntry(makeEntry({ id: "stashed-while-encoding" }));
    expect(
      usePromptStashStore.getState().entries.find((entry) => entry.id === "pending-restore")
        ?.pendingImageCount,
    ).toBe(1);

    store.finalizeEntryImages("pending-restore", {
      attachments: [
        {
          id: "img-finalized",
          name: "finalized.webp",
          mimeType: "image/webp",
          sizeBytes: 12,
          dataUrl: "data:image/webp;base64,BBBB",
        },
      ],
      droppedImageNames: ["too-large.png"],
      unreadableImageNames: ["unreadable.png"],
    });

    const { entry: taken } = store.takeEntry("pending-restore");
    expect(taken).not.toBe(menuSnapshot);
    expect(taken).toMatchObject({
      attachments: [
        {
          id: "img-finalized",
          name: "finalized.webp",
        },
      ],
      droppedImageNames: ["too-large.png"],
      unreadableImageNames: ["unreadable.png"],
      pendingImageCount: 0,
    });
  });

  it("preserves uploaded file references without storing file contents", () => {
    const store = usePromptStashStore.getState();
    const file = {
      id: "file-1",
      name: "report.pdf",
      mimeType: "application/pdf",
      sizeBytes: 42,
      attachmentId: "pending-report-pdf",
    };

    writePromptStashStorageForTest(
      JSON.stringify({
        version: 1,
        state: { entries: [{ ...makeEntry({ id: "with-file" }), files: [file] }] },
      }),
    );
    store.finalizeEntryImages("with-file", {
      attachments: [],
      droppedImageNames: [],
      unreadableImageNames: [],
    });

    expect(usePromptStashStore.getState().entries[0]?.files).toEqual([file]);
  });

  it("finalizeEntryImages reports false when the entry was already taken", () => {
    const store = usePromptStashStore.getState();
    store.stashEntry({ ...makeEntry({ id: "racing" }), pendingImageCount: 1 });
    store.takeEntry("racing");

    const { attached } = store.finalizeEntryImages("racing", {
      attachments: [],
      droppedImageNames: [],
      unreadableImageNames: [],
    });

    expect(attached).toBe(false);
  });

  it("settles a pending count left behind by a crashed or closed session", () => {
    writePromptStashStorageForTest(
      JSON.stringify({
        version: 1,
        state: {
          entries: [{ ...makeEntry({ id: "orphan" }), pendingImageCount: 2 }],
        },
      }),
    );

    const entry = usePromptStashStore.getState().entries[0];
    expect(entry?.pendingImageCount).toBe(0);
    expect(entry?.unreadableImageNames).toHaveLength(2);
  });

  it("ignores malformed shapes seeded under the current-format key", () => {
    writePromptStashStorageForTest(
      JSON.stringify({
        version: 1,
        state: { queuesByScopeKey: { "provider:claudeAgent": [] } },
      }),
    );
    expect(usePromptStashStore.getState().entries).toEqual([]);
  });

  // regression: #35010 stashing in one tab erased what another tab stashed after it loaded
  it("keeps an entry another tab stashed after this tab loaded", async () => {
    const sharedStorage = createMemoryStorage();
    vi.stubGlobal("localStorage", sharedStorage);
    vi.stubGlobal("window", new EventTarget());
    vi.resetModules();
    try {
      const thisTab = await import("./promptStashStore");
      sharedStorage.setItem(
        PROMPT_STASH_STORAGE_KEY,
        JSON.stringify({ version: 1, state: { entries: [makeEntry({ id: "other-tab" })] } }),
      );
      window.dispatchEvent(Object.assign(new Event("storage"), { key: PROMPT_STASH_STORAGE_KEY }));

      thisTab.usePromptStashStore.getState().stashEntry(makeEntry({ id: "this-tab" }));

      const saved = JSON.parse(sharedStorage.getItem(PROMPT_STASH_STORAGE_KEY) as string);
      expect(saved.state.entries.map((entry: PromptStashEntry) => entry.id)).toEqual([
        "this-tab",
        "other-tab",
      ]);

      thisTab.usePromptStashStore.getState().stashEntry({
        ...makeEntry({ id: "encoding-image" }),
        pendingImageCount: 1,
      });
      vi.resetModules();
      const secondTab = await import("./promptStashStore");
      const finalized = makeEntry({ id: "encoding-image", attachmentChars: 12 }).attachments;
      thisTab.usePromptStashStore.getState().finalizeEntryImages("encoding-image", {
        attachments: finalized,
        droppedImageNames: [],
        unreadableImageNames: [],
      });
      secondTab.usePromptStashStore.getState().stashEntry(makeEntry({ id: "second-tab-new" }));
      const afterFinalization = JSON.parse(
        sharedStorage.getItem(PROMPT_STASH_STORAGE_KEY) as string,
      );
      expect(
        afterFinalization.state.entries.find(
          (entry: PromptStashEntry) => entry.id === "encoding-image",
        )?.attachments,
      ).toEqual(finalized);
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it.each(["restore", "take"] as const)(
    "keeps a failed finalize after another tab stashes, then handles %s",
    async (action) => {
      const storage = createMemoryStorage();
      vi.stubGlobal("localStorage", {
        ...storage,
        setItem: (key: string, value: string) => {
          if (value.includes("rejected-image")) throw new Error("QuotaExceededError");
          storage.setItem(key, value);
        },
      });
      vi.resetModules();
      try {
        const { usePromptStashStore: store } = await import("./promptStashStore");
        store.getState().stashEntry({ ...makeEntry({ id: "too-big" }), pendingImageCount: 1 });
        vi.resetModules();
        const { usePromptStashStore: otherTab } = await import("./promptStashStore");
        const { attachments } = makeEntry({ id: "rejected-image", attachmentChars: 4 });
        const images = { attachments, droppedImageNames: [], unreadableImageNames: [] };
        expect(store.getState().finalizeEntryImages("too-big", images)).toEqual({
          attached: true,
          durable: false,
        });
        otherTab.getState().stashEntry(makeEntry({ id: "unrelated" }));

        if (action === "take") {
          otherTab.getState().takeEntry("too-big");
          expect(store.getState().finalizeEntryImages("too-big", images)).toEqual({
            attached: false,
            durable: true,
          });
          expect(store.getState().takeEntry("too-big").entry).toBeNull();
          return;
        }

        expect(store.getState().takeEntry("too-big").entry).toMatchObject({
          attachments,
          unreadableImageNames: [],
        });
      } finally {
        vi.unstubAllGlobals();
        vi.resetModules();
      }
    },
  );
});

describe("prompt stash context records", () => {
  it("restores the records behind a persisted prompt's chips", () => {
    const records = [
      {
        version: 1 as const,
        kind: "thread" as const,
        contextId: ComposerContextId.make("thread_reference"),
        label: "Reference thread",
        threadId: ThreadId.make("reference:thread"),
        title: "Reference thread",
      },
      {
        version: 1 as const,
        kind: "response" as const,
        contextId: ComposerContextId.make("response_quote"),
        label: "Quoted response",
        itemId: TurnItemId.make("response:item"),
        citation: {
          version: 2 as const,
          threadId: ThreadId.make("reference:thread"),
          messageId: MessageId.make("reference:message"),
          text: "quote",
          start: 0,
          end: 5,
          prefix: "",
          suffix: "",
          comment: "Retained reply comment",
        },
        subagents: [{ threadId: ThreadId.make("child:thread"), title: "Child" }],
      },
      {
        version: 1 as const,
        contextId: ComposerContextId.make("ctx-1"),
        kind: "terminal" as const,
        label: "Terminal 1 line 4",
        terminalId: "default",
        terminalLabel: "Terminal 1",
        lineStart: 4,
        lineEnd: 4,
        text: "boom",
      },
    ];
    writePromptStashStorageForTest(
      JSON.stringify({
        version: 1,
        state: {
          entries: [
            {
              id: "entry-records",
              createdAt: "2026-01-01T00:00:00.000Z",
              prompt: "see [Terminal 1 line 4](t3-context://v1/terminal/ctx-1)",
              attachments: [],
              droppedImageNames: [],
              records,
            },
          ],
        },
      }),
    );
    const taken = usePromptStashStore.getState().takeEntry("entry-records");
    expect(taken.entry?.records).toEqual(records);
  });
});
