import { ThreadId } from "@t3tools/contracts/single-server";
import { describe, expect, it } from "vite-plus/test";

import { previewRuntimeTabId } from "./previewRuntimeTabId";

describe("previewRuntimeTabId", () => {
  it("rejects a pinned operation target after the server epoch changes", () => {
    const ref = {
      threadId: ThreadId.make("thread-a"),
    };
    const runtimeTabId = previewRuntimeTabId(ref, "epoch-a", "tab_1");

    expect(runtimeTabId).toBe('["thread-a","epoch-a","tab_1"]');
    expect(
      previewRuntimeTabId({ threadId: ThreadId.make("thread-b") }, "epoch-a", "tab_1"),
    ).not.toBe(runtimeTabId);
    expect(previewRuntimeTabId(ref, "epoch-a", "tab_2")).not.toBe(runtimeTabId);
    expect(previewRuntimeTabId(ref, "epoch-a", "tab_1")).toBe(runtimeTabId);
    expect(previewRuntimeTabId(ref, "epoch-b", "tab_1")).not.toBe(runtimeTabId);
  });
});
