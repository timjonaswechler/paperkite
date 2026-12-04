import { describe, expect, it } from "vite-plus/test";
import { ThreadId } from "@t3tools/contracts";
import { relabelThreadLinks } from "./threadLinksCopy.ts";
import { getProjectFaviconCacheKey, getProjectFaviconResourceKey } from "./projectFavicon.ts";

describe("local copy metadata", () => {
  it("refreshes a raw thread title, preserves unavailable labels and shields code", () => {
    const lookups: Array<string> = [];
    const result = relabelThreadLinks(
      "[old](t3-thread://v3/thread-1) [kept](t3-thread://v3/thread-2) `<t3-thread://v3/thread-3>`",
      (ref) => {
        lookups.push(ref.threadId);
        return ref.threadId === ThreadId.make("thread-1") ? "Current" : undefined;
      },
    );
    expect(result).toBe("[Current](t3-thread://v3/thread-1) kept `<t3-thread://v3/thread-3>`");
    expect(lookups).toEqual(["thread-1", "thread-2"]);
  });
  it("does not reinterpret legacy qualified links", () => {
    let calls = 0;
    const legacy = "<t3-thread://v2/other-installation/thread-1>";
    expect(
      relabelThreadLinks(legacy, () => {
        calls++;
        return "wrong";
      }),
    ).toBe(legacy);
    expect(calls).toBe(0);
  });
  it("keys favicon resources and byte revisions, never an origin namespace or renewed signature", () => {
    expect(getProjectFaviconResourceKey("/workspace", "icon.png")).toBe(
      '["/workspace","icon.png"]',
    );
    expect(getProjectFaviconResourceKey("/workspace")).not.toBe(
      getProjectFaviconResourceKey("/other"),
    );
    const first = getProjectFaviconCacheKey(
      "/workspace",
      "https://one.test/assets/revision-4?signature=one",
    );
    expect(first).toBe('["/workspace","revision-4"]');
    expect(first).toBe(
      getProjectFaviconCacheKey(
        "/workspace",
        "https://one.test/assets/revision-4?signature=renewed",
      ),
    );
    expect(first).not.toBe(
      getProjectFaviconCacheKey("/workspace", "https://one.test/assets/revision-5"),
    );
  });
});
