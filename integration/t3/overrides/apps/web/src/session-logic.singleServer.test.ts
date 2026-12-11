import { ComposerContextId, MessageId, RunId, ThreadId, TurnItemId } from "@t3tools/contracts";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/single-server";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";
import {
  deriveTimelineEntriesFromVisibleTurnItems,
  deriveTimelineEntriesFromVisibleTurnItemsWithState,
  workEntryIndicatesToolFailure,
  workEntryDisplayIndicatesToolFailure,
  type WorkLogEntry,
} from "./session-logic";

const now = DateTime.makeUnsafe("2026-10-01T00:00:00Z");
const threadId = ThreadId.make("timeline");
const runId = RunId.make("timeline-run");
function base(id: string) {
  return {
    id: TurnItemId.make(id),
    threadId,
    runId,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 0,
    status: "completed" as const,
    title: null,
    startedAt: now,
    completedAt: now,
    updatedAt: now,
  };
}
function row(item: OrchestrationV2TurnItem, position: number): OrchestrationV2ProjectedTurnItem {
  return { position, visibility: "local", sourceThreadId: threadId, sourceItemId: item.id, item };
}
const user: Extract<OrchestrationV2TurnItem, { type: "user_message" }> = {
  ...base("user"),
  type: "user_message",
  messageId: MessageId.make("message-user"),
  text: "Inspect context",
  attachments: [],
  inputIntent: "turn_start",
  createdBy: "user",
  creationSource: "web",
  context: {
    version: 1,
    records: [
      {
        kind: "thread",
        version: 1,
        contextId: ComposerContextId.make("source-context"),
        label: "Source",
        threadId: ThreadId.make("source-thread"),
        title: "Source thread",
      },
    ],
  },
};
const tool: Extract<OrchestrationV2TurnItem, { type: "command_execution" }> = {
  ...base("tool"),
  type: "command_execution",
  input: "run checks",
  output: "no failures",
  exitCode: 0,
};
const assistant: Extract<OrchestrationV2TurnItem, { type: "assistant_message" }> = {
  ...base("assistant"),
  type: "assistant_message",
  messageId: MessageId.make("message-assistant"),
  text: "Initial",
  streaming: true,
  status: "running",
  completedAt: null,
};

describe("ID-free native timeline", () => {
  it("retains actual context refs, canonical item order and unchanged entry identities while streaming", () => {
    const userRow = row(user, 0),
      toolRow = row(tool, 1),
      assistantRow = row(assistant, 2);
    const first = deriveTimelineEntriesFromVisibleTurnItemsWithState({
      visibleTurnItems: [userRow, toolRow, assistantRow],
      optimisticMessages: [],
    });
    const updated = row(
      { ...assistant, text: "Updated", updatedAt: DateTime.add(now, { seconds: 1 }) },
      2,
    );
    const next = deriveTimelineEntriesFromVisibleTurnItemsWithState(
      { visibleTurnItems: [userRow, toolRow, updated], optimisticMessages: [] },
      first,
    );
    expect(next.entries.map((entry) => entry.id)).toEqual([
      "message-user",
      "tool",
      "message-assistant",
    ]);
    expect(next.entries[0]).toBe(first.entries[0]);
    expect(next.entries[1]).toBe(first.entries[1]);
    expect(next.entries[0]?.kind === "message" && next.entries[0].message.context).toBe(
      user.context,
    );
    expect(next.entries[2]?.kind === "message" && next.entries[2].message.text).toBe("Updated");
    expect(user.context?.records[0]).not.toHaveProperty("environmentId");
  });

  it("deduplicates optimistic messages against committed IDs and keeps workspace preparation rows out", () => {
    const entries = deriveTimelineEntriesFromVisibleTurnItems({
      visibleTurnItems: [
        row(user, 0),
        row({ ...tool, id: TurnItemId.make("preparing"), input: "Preparing workspace" }, 1),
        row(assistant, 2),
      ],
      optimisticMessages: [
        {
          id: user.messageId,
          role: "user",
          text: user.text,
          runId,
          streaming: false,
          createdAt: DateTime.formatIso(now),
          updatedAt: DateTime.formatIso(now),
          inputIntent: "turn_start",
        },
      ],
    });
    expect(entries.map((entry) => entry.id)).toEqual(["message-user", "message-assistant"]);
  });

  it("preserves exit-code and tool-output failure semantics without interpreting user context", () => {
    const common = {
      id: "work",
      createdAt: DateTime.formatIso(now),
      label: "tool",
      tone: "tool" as const,
    };
    const successful: WorkLogEntry = {
      ...common,
      itemType: "command_execution",
      structuredPayload: { ...tool, output: "exit code 2 would be expected", exitCode: 0 },
      detail: "exit code 2 would be expected",
    };
    expect(workEntryIndicatesToolFailure(successful)).toBe(false);
    expect(workEntryDisplayIndicatesToolFailure(successful)).toBe(false);
    const failed: WorkLogEntry = {
      ...common,
      itemType: "command_execution",
      structuredPayload: { ...tool, exitCode: 2 },
    };
    expect(workEntryIndicatesToolFailure(failed)).toBe(true);
    expect(workEntryDisplayIndicatesToolFailure(failed)).toBe(true);
    expect(
      workEntryIndicatesToolFailure({
        ...common,
        tone: "info",
        itemType: "user_message",
        structuredPayload: user,
      }),
    ).toBe(false);
  });
});
