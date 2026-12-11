import { ThreadId } from "@t3tools/contracts";
import { threadRef } from "@t3tools/client-runtime/single-server/references";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { DraftId } from "../composerDraftStore";
import {
  beginSnapShotAnimation,
  dismissAllSnapShotAnimations,
  dismissSnapShotAnimation,
  finishSnapShotAnimation,
  getPendingSnapShotAnimations,
  pendingSnapShotAnimationIdsForTarget,
  scheduleSnapShotAnimationDestination,
  shouldAnimateSnapShotArrival,
  updateSnapShotAnimationSource,
} from "./snapShotAnimation";

const dismiss = vi.fn(async () => undefined);
beforeEach(() => {
  vi.stubGlobal("window", { desktopBridge: { dismissSnapShotAnimation: dismiss } });
  dismissAllSnapShotAnimations();
  dismiss.mockClear();
});
afterEach(() => {
  dismissAllSnapShotAnimations();
  vi.unstubAllGlobals();
});

it("bounds arrival animation to a recent capture, never future or malformed timestamps", () => {
  const now = Date.parse("2026-10-01T00:00:10Z");
  expect(shouldAnimateSnapShotArrival("2026-10-01T00:00:00Z", now)).toBe(true);
  expect(shouldAnimateSnapShotArrival("2026-09-30T23:59:59Z", now)).toBe(false);
  expect(shouldAnimateSnapShotArrival("2026-10-01T00:00:11Z", now)).toBe(false);
  expect(shouldAnimateSnapShotArrival("not a time", now)).toBe(false);
});

it("keeps one owner per capture and matches actual thread/draft targets", async () => {
  const thread = threadRef(ThreadId.make("capture-thread"));
  const other = threadRef(ThreadId.make("other-thread"));
  beginSnapShotAnimation("capture", thread);
  beginSnapShotAnimation("capture", other);
  beginSnapShotAnimation("draft-capture", DraftId.make("draft-capture-owner"));
  expect(pendingSnapShotAnimationIdsForTarget(getPendingSnapShotAnimations(), thread)).toEqual([
    "capture",
  ]);
  expect(pendingSnapShotAnimationIdsForTarget(getPendingSnapShotAnimations(), other)).toEqual([]);
  const source = {
    kind: "snap-shot" as const,
    capturedAt: "2026-10-01T00:00:00Z",
    appName: "Editor",
    windowTitle: "Notes",
  };
  updateSnapShotAnimationSource("capture", source);
  expect(getPendingSnapShotAnimations().find((capture) => capture.id === "capture")?.source).toBe(
    source,
  );
  await dismissSnapShotAnimation("capture");
  expect(dismiss).toHaveBeenCalledExactlyOnceWith("capture");
  expect(getPendingSnapShotAnimations().map((capture) => capture.id)).toEqual(["draft-capture"]);
});

describe("destination mount ownership", () => {
  it("does not dismiss a capture during a same-tick destination remount", async () => {
    beginSnapShotAnimation("remount", threadRef(ThreadId.make("capture-thread")));
    const started = vi.fn();
    const removeFirst = scheduleSnapShotAnimationDestination("remount", started);
    removeFirst();
    const removeSecond = scheduleSnapShotAnimationDestination("remount", started);
    await Promise.resolve();
    expect(started).toHaveBeenCalledTimes(1);
    expect(dismiss).not.toHaveBeenCalled();
    removeSecond();
    await Promise.resolve();
    expect(dismiss).toHaveBeenCalledExactlyOnceWith("remount");
    expect(getPendingSnapShotAnimations()).toEqual([]);
  });

  it("does not run disposed starts or dismiss already-finished captures", async () => {
    beginSnapShotAnimation("cancelled", threadRef(ThreadId.make("capture-thread")));
    const started = vi.fn();
    const remove = scheduleSnapShotAnimationDestination("cancelled", started);
    finishSnapShotAnimation("cancelled");
    remove();
    remove();
    await Promise.resolve();
    expect(started).not.toHaveBeenCalled();
    expect(dismiss).not.toHaveBeenCalled();
  });
});
