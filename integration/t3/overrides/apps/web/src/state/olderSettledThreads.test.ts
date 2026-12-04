import { ProjectId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";
import { isListedSettledThread, olderSettledCountKey } from "./olderSettledThreads";

const cut = DateTime.makeUnsafe("2026-09-04T00:00:00Z");
function row(id: string, at: string) {
  const threadId = ThreadId.make(id);
  return {
    id: threadId,
    projectId: ProjectId.make("project"),
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
    settledOverride: "settled" as const,
    settledAt: DateTime.makeUnsafe(at),
    createdAt: DateTime.makeUnsafe("2026-01-01T00:00:00Z"),
  };
}
it("invalidates older counts for an old row leaving the cut or a new removal sequence", () => {
  const old = row("old", "2026-09-03T00:00:00Z");
  expect(olderSettledCountKey([old], DateTime.toEpochMillis(cut), new Map())).toBe(
    "0|old:project:1",
  );
  expect(
    olderSettledCountKey(
      [{ ...old, settledOverride: "active" }],
      DateTime.toEpochMillis(cut),
      new Map(),
    ),
  ).toBe("0|old:project:0");
  expect(olderSettledCountKey([old], DateTime.toEpochMillis(cut), new Map([[old.id, 17]]))).toBe(
    "17|old:project:1",
  );
  const child = {
    ...old,
    lineage: {
      ...old.lineage,
      parentThreadId: ThreadId.make("parent"),
      relationshipToParent: "subagent" as const,
    },
  };
  expect(olderSettledCountKey([child], DateTime.toEpochMillis(cut), new Map())).toBe("0|");
});
it("keeps a bounded settled prefix with deterministic ties and no invented server scope", () => {
  const cursor = { settledAt: "2026-09-03T00:00:00.000Z", threadId: ThreadId.make("m") };
  expect(isListedSettledThread(row("a", "2026-09-03T00:00:00Z"), cursor)).toBe(true);
  expect(isListedSettledThread(row("z", "2026-09-03T00:00:00Z"), cursor)).toBe(false);
  expect(isListedSettledThread(row("z", "2026-09-04T00:00:00Z"), cursor)).toBe(true);
  expect(isListedSettledThread(row("a", "2026-09-02T00:00:00Z"), cursor)).toBe(false);
  expect(isListedSettledThread(row("a", "2026-09-02T00:00:00Z"), null)).toBe(true);
});
