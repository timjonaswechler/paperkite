import { ThreadId, TurnItemId } from "@t3tools/contracts/single-server";
import * as DateTime from "effect/DateTime";
import { threadKey } from "@t3tools/client-runtime/single-server/references";
import { useDocumentComparisonStore } from "./paperkite/DocumentComparisonStore";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { resolveToolCallDiffTarget } from "./diffPanelStore";

describe("diffPanelStore", () => {
  it("keeps a tool-call selection", () => {
    const ref = { threadId: ThreadId.make("thread") };
    const target = {
      threadId: ThreadId.make("child"),
      itemId: TurnItemId.make("edit"),
      revision: "1",
    };
    useDocumentComparisonStore.getState().select(ref, target);
    expect(useDocumentComparisonStore.getState().byThreadKey[threadKey(ref)]).toEqual(target);
  });

  beforeEach(() => {
    useDocumentComparisonStore.setState({ byThreadKey: {} });
  });

  it("refreshes a live tool-call target when its source item completes", () => {
    const target = {
      threadId: ThreadId.make("child"),
      itemId: TurnItemId.make("edit"),
      revision: "live",
    };
    const now = DateTime.makeUnsafe("2026-10-28T00:00:00Z");
    const row = {
      position: 0,
      visibility: "local" as const,
      sourceThreadId: target.threadId,
      sourceItemId: target.itemId,
      item: {
        id: target.itemId,
        threadId: target.threadId,
        runId: null,
        nodeId: null,
        providerThreadId: null,
        providerTurnId: null,
        nativeItemRef: null,
        parentItemId: null,
        ordinal: 1,
        status: "running" as const,
        title: null,
        startedAt: now,
        completedAt: null,
        updatedAt: now,
        type: "file_change" as const,
        fileName: "a.ts",
      },
    };
    expect(resolveToolCallDiffTarget(target, [row])).toBe(target);
    const completed = {
      ...row,
      item: { ...row.item, status: "completed" as const, completedAt: now },
    };
    expect(resolveToolCallDiffTarget(target, [completed])).toEqual({
      ...target,
      revision: DateTime.formatIso(now),
    });
    expect(
      resolveToolCallDiffTarget(target, [{ ...completed, sourceThreadId: ThreadId.make("other") }]),
    ).toBe(target);
    expect(resolveToolCallDiffTarget(target, [])).toBe(target);
  });
});
