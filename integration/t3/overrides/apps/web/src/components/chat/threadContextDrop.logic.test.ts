import { ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { droppedThreadContextRecord } from "./threadContextDrop.logic";

describe("droppedThreadContextRecord", () => {
  it.each([null, { title: "Cached title" }])(
    "uses the search result title even when the sidebar shell is %s",
    (shell) => {
      const ref = {
        threadId: ThreadId.make("search-result"),
        title: "Search result",
      };
      expect(droppedThreadContextRecord(ref, shell)).toEqual({
        version: 1,
        kind: "thread",
        contextId: "thread_search-result",
        label: "Search result",
        threadId: "search-result",
        title: "Search result",
      });
    },
  );

  it("uses the sidebar title for a drag without search metadata", () => {
    const ref = {
      threadId: ThreadId.make("sidebar-thread"),
    };
    expect(droppedThreadContextRecord(ref, { title: "Sidebar thread" })).toEqual({
      version: 1,
      kind: "thread",
      contextId: "thread_sidebar-thread",
      label: "Sidebar thread",
      threadId: "sidebar-thread",
      title: "Sidebar thread",
    });
    expect(droppedThreadContextRecord(ref, null)).toBeNull();
  });
});
