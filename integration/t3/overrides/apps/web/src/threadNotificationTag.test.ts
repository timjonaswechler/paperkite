import { expect, it } from "vite-plus/test";
import { ThreadId } from "@t3tools/contracts/single-server";
import { threadNotificationTag } from "./threadNotifications";
it("keeps stable, short Windows tags for distinct raw thread IDs", () => {
  const first = threadNotificationTag(ThreadId.make("thread-a"));
  expect(first).toMatch(/^[a-f0-9]{16}$/);
  expect(first).toBe(threadNotificationTag(ThreadId.make("thread-a")));
  expect(first).not.toBe(threadNotificationTag(ThreadId.make("thread-b")));
});
