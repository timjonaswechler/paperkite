import { ThreadId } from "@t3tools/contracts";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/single-server";
import { describe, expect, it, vi } from "vite-plus/test";

vi.mock("../state/orchestration", async () => {
  const { Atom, AsyncResult } = await import("effect/reactivity");
  return { orchestration: { archivedShellSnapshot: () => Atom.make(AsyncResult.initial(false)) } };
});
vi.mock("../state/server", async () => {
  const { Atom } = await import("effect/reactivity");
  return { serverSettingsAtom: Atom.make({ hideTaggedThreads: false, hiddenThreadTags: [] }) };
});
vi.mock("../state/threads", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    threadShells: { hiddenThreadKeysAtom: Atom.make(new Set()), threadRefsAtom: Atom.make([]) },
  };
});

import { visibleArchivedThreads } from "./archivedThreadsState";

type Row = Pick<OrchestrationV2ThreadShell, "id" | "lineage" | "tags" | "delegatedFrom">;
function row(id: string, parent?: string, tags?: readonly string[]): Row {
  return {
    id: ThreadId.make(id),
    lineage: {
      parentThreadId: null,
      relationshipToParent: null,
      rootThreadId: ThreadId.make(id),
    },
    ...(tags ? { tags } : {}),
    ...(parent ? { delegatedFrom: { threadId: ThreadId.make(parent), title: parent } } : {}),
  };
}

const input = {
  hiddenTags: ["private"],
  hiddenLiveThreadIds: new Set<string>(),
  liveThreadIds: new Set<string>(),
};

describe("single-server archive visibility", () => {
  it("follows archived/live parents instead of a child's own tags", () => {
    const threads = [
      row("private-parent", undefined, ["private"]),
      row("hidden-child", "private-parent"),
      row("live-child", "live-parent", ["private"]),
      row("missing-child", "missing-parent"),
      row("public"),
    ];
    expect(
      visibleArchivedThreads({ ...input, threads, liveThreadIds: new Set(["live-parent"]) }).map(
        (thread) => thread.id,
      ),
    ).toEqual(["live-child", "public"]);
    expect(
      visibleArchivedThreads({
        ...input,
        threads: [row("child", "hidden-live")],
        hiddenLiveThreadIds: new Set(["hidden-live"]),
      }),
    ).toEqual([]);
  });

  it("does not hide unknown parents when filtering is disabled or recurse forever on cycles", () => {
    const threads = [row("unloaded", "unknown"), row("first", "second"), row("second", "first")];
    expect(visibleArchivedThreads({ ...input, threads, hiddenTags: null })).toBe(threads);
    expect(visibleArchivedThreads({ ...input, threads }).map((thread) => thread.id)).toEqual([
      "first",
      "second",
    ]);
  });
});
