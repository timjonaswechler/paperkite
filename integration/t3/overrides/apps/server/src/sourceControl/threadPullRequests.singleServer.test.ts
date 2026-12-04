import { expect, it } from "@effect/vitest";
import { ThreadId, type ThreadPullRequestLink } from "@t3tools/contracts/single-server";
import { applyThreadPullRequestLinkUpdate } from "./threadPullRequests.ts";

it("updates only the matching saved link while preserving ID-free thread context and provenance", () => {
  const first: ThreadPullRequestLink = {
    host: "example.test",
    repository: "team/app",
    number: 17,
    url: "https://example.test/team/app/pull/17",
    source: "manual",
    linkedAt: "2026-01-01T00:00:00.000Z",
    snapshot: null,
    stack: null,
  };
  const other = { ...first, number: 29, url: "https://example.test/team/app/pull/29" };
  const context = { version: 1 as const, records: [] };
  const origin = { threadId: ThreadId.make("parent-thread"), title: "Parent" };
  const thread = { delegatedFrom: origin, context, pullRequests: [first, other] };
  const updated = { ...first, linkedAt: "2026-02-01T00:00:00.000Z" };
  const result = applyThreadPullRequestLinkUpdate(thread, updated);
  expect(result.pullRequests).toEqual([updated, other]);
  expect(result.pullRequests[0]).toBe(updated);
  expect(result.pullRequests[1]).toBe(other);
  expect(result.context).toBe(context);
  expect(result.delegatedFrom).toBe(origin);
  expect(thread.pullRequests).toEqual([first, other]);
});
