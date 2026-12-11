import { expect, expectTypeOf, it } from "vite-plus/test";
import { ProviderInstanceId, ProviderThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { isLiveSubagentTurnItem } from "./state/subagent-runtime.ts";
import {
  deriveLatestContextWindowSnapshot,
  latestProviderTurnTokenUsage,
} from "./state/context-window.ts";
import { resolvePendingHandoff } from "./handoff.ts";

it("narrows sparse subagent input without inventing Native DTO fields", () => {
  const running = {
    type: "subagent" as const,
    status: "running" as const,
    opaque: { value: "running" },
  };
  const completed = {
    type: "subagent" as const,
    status: "completed" as const,
    opaque: { value: "completed" },
  };
  const message = { type: "user_message" as const, text: "Hello" };
  const live = [running, completed, message].filter(isLiveSubagentTurnItem);
  expectTypeOf<(typeof live)[number]>().toEqualTypeOf<typeof running | typeof completed>();
  expect(live).toHaveLength(1);
  expect(live[0]).toBe(running);
});

it("selects the active provider's report and derives independent token arithmetic from sparse rows", () => {
  const active = ProviderThreadId.make("active");
  const selected = { usedTokens: 40, maxTokens: 100, updatedAt: "2026-06-20T00:00:00.000Z" };
  const unrelated = { usedTokens: 900, maxTokens: 1000, updatedAt: "2026-06-20T00:10:00.000Z" };
  const usage = latestProviderTurnTokenUsage(
    [
      { providerThreadId: active, tokenUsage: selected },
      { providerThreadId: ProviderThreadId.make("retired"), tokenUsage: unrelated },
    ],
    undefined,
    { id: active, contextUsage: null },
  );
  expect(usage).toBe(selected);
  const entries = [
    { item: { type: "user_message" as const, text: "Hello", runId: null, attachments: [] } },
  ];
  const snapshot = deriveLatestContextWindowSnapshot(entries, usage);
  expect(snapshot).toMatchObject({
    usedTokens: 40,
    remainingTokens: 60,
    usedPercentage: 40,
    remainingPercentage: 60,
  });
});

it("resolves pending handoff from only consumed run fields and keeps model selections intact", () => {
  const from = { instanceId: ProviderInstanceId.make("first"), model: "first-model" };
  const to = { instanceId: ProviderInstanceId.make("second"), model: "second-model" };
  const result = resolvePendingHandoff(
    {
      runs: [
        {
          status: "running",
          startedAt: DateTime.makeUnsafe("2026-06-20T00:00:00.000Z"),
          contextHandoffId: null,
          modelSelection: from,
        },
      ],
      visibleTurnItems: [{}],
    },
    to,
    [],
  );
  expect(result).toEqual({ from: [from], to });
  expect(result?.from[0]).toBe(from);
  expect(result?.to).toBe(to);
});
