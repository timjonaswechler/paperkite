import {
  DEFAULT_CLIENT_SETTINGS,
  type PreviewSessionSnapshot,
  type ThreadRef,
} from "@t3tools/contracts/single-server";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import { it } from "@effect/vitest";
import { AsyncResult } from "effect/reactivity";
import { afterEach, beforeEach, describe, expect, vi } from "vite-plus/test";

import type { OpenPreviewMutation } from "~/browser/openFileInPreview";
import { resetBrowserHistoryForTests, useBrowserHistoryStore } from "~/browserHistoryStore";
import {
  __resetClientSettingsPersistenceForTests,
  __setClientSettingsForTests,
} from "~/hooks/useSettings";
import { readThreadPreviewState, resetPreviewStateForTests } from "~/previewStateStore";
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import * as entities from "~/state/entities";
import * as serverState from "~/state/server";
import { makeServerConfig } from "../../../test/fakeServer";
import { openTerminalLinkInPreview } from "./openTerminalLinkInPreview";

const threadRef = { threadId: "thread-1" as ThreadRef["threadId"] };
const snapshot: PreviewSessionSnapshot = {
  threadId: threadRef.threadId,
  tabId: "terminal-tab",
  navStatus: { _tag: "Loading", url: "https://t3.chat/", title: "" },
  canGoBack: false,
  canGoForward: false,
  updatedAt: "2026-06-11T23:00:00.000Z",
};

beforeEach(() => {
  resetPreviewStateForTests();
  resetBrowserHistoryForTests();
  useRightPanelStore.setState({
    byThreadKey: {},
    threadPanelVisibilityByThreadKey: {},
    userActionRevisionByThreadKey: {},
    closeRevisionByThreadKey: {},
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    browserLinkTarget: "app",
    browserDefaultViewport: { _tag: "freeform", width: 1280, height: 720 },
    browserDefaultProfileId: "work",
    browserProfiles: [{ id: "work", name: "Work", kind: "persistent" }],
    browserDefaultZoomFactor: 0.8,
    browserDefaultAppearance: "dark",
  });
  vi.spyOn(serverState, "readServerConfig").mockReturnValue(
    makeServerConfig({ serverBrowser: true, providers: [] }),
  );
  // The thread has no shell yet; keep history's real pending-visit path without a connection.
  vi.spyOn(entities, "readThreadShell").mockReturnValue(null);
});

afterEach(() => {
  __resetClientSettingsPersistenceForTests();
  vi.restoreAllMocks();
});

describe("openTerminalLinkInPreview", () => {
  it.effect("does not report or fall back when opening the preview is interrupted", () =>
    Effect.gen(function* () {
      const fallbackToBrowser = vi.fn();
      using reportError = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const started = Deferred.makeUnsafe<void>();
      const acquired = Deferred.makeUnsafe<void>();
      const outcome = Promise.withResolvers<Awaited<ReturnType<OpenPreviewMutation>>>();
      let finalized = false;
      let aborted = false;
      const operation = yield* Effect.scoped(
        Effect.gen(function* () {
          yield* Deferred.await(started);
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              finalized = true;
            }),
          );
          return yield* Effect.promise<never>((signal) => {
            signal.addEventListener(
              "abort",
              () => {
                aborted = true;
              },
              { once: true },
            );
            Deferred.doneUnsafe(acquired, Effect.void);
            return new Promise<never>(() => undefined);
          });
        }),
      ).pipe(Effect.forkScoped);
      const openPreview = vi.fn<OpenPreviewMutation>(() => {
        Deferred.doneUnsafe(started, Effect.void);
        return outcome.promise;
      });
      const opening = openTerminalLinkInPreview({
        url: "http://localhost:5173/",
        threadRef,
        openPreview,
        fallbackToBrowser,
        forceBrowser: false,
      });
      yield* Effect.gen(function* () {
        yield* Deferred.await(acquired);
        expect(openPreview).toHaveBeenCalledOnce();
      }).pipe(
        Effect.ensuring(
          Effect.gen(function* () {
            yield* Fiber.interrupt(operation);
            const exit = yield* Fiber.await(operation);
            outcome.resolve(
              Exit.isFailure(exit)
                ? AsyncResult.failure(exit.cause)
                : AsyncResult.success(exit.value),
            );
            yield* Effect.promise(() => opening);
            expect(Exit.isFailure(exit)).toBe(true);
            if (Exit.isFailure(exit)) expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
          }),
        ),
      );
      expect(aborted).toBe(true);
      expect(finalized).toBe(true);
      expect(reportError).not.toHaveBeenCalled();
      expect(fallbackToBrowser).not.toHaveBeenCalled();
      expect(readThreadPreviewState(threadRef).sessions).toEqual({});
      expect(useRightPanelStore.getState().byThreadKey).toEqual({});
      expect(useBrowserHistoryStore.getState().pendingVisitsByThreadKey).toEqual({});
    }),
  );

  it("opens a server tab with the default zoom and appearance", async () => {
    const openPreview = vi.fn<OpenPreviewMutation>(async () =>
      AsyncResult.failure(Cause.interrupt()),
    );
    await openTerminalLinkInPreview({
      url: "https://t3.chat/",
      threadRef,
      openPreview,
      fallbackToBrowser: vi.fn(),
      forceBrowser: false,
    });
    expect(openPreview).toHaveBeenCalledExactlyOnceWith({
      threadId: threadRef.threadId,
      url: "https://t3.chat/",
      viewport: { _tag: "freeform", width: 1280, height: 720 },
      profileId: "work",
      runtime: "server",
      zoomFactor: 0.8,
      colorScheme: "dark",
    });
  });

  it.each([true, false])(
    "honors the serverBrowser capability (%s) before mutation",
    async (capable) => {
      vi.mocked(serverState.readServerConfig).mockReturnValue(
        makeServerConfig({ serverBrowser: capable, providers: [] }),
      );
      const openPreview = vi.fn<OpenPreviewMutation>(async () => AsyncResult.success(snapshot));
      const fallbackToBrowser = vi.fn();
      using reportError = vi.spyOn(console, "error").mockImplementation(() => undefined);
      await openTerminalLinkInPreview({
        url: "https://t3.chat/",
        threadRef,
        openPreview,
        fallbackToBrowser,
        forceBrowser: false,
      });
      if (capable) {
        expect(openPreview).toHaveBeenCalledOnce();
        expect(fallbackToBrowser).not.toHaveBeenCalled();
        expect(readThreadPreviewState(threadRef).snapshot).toEqual(snapshot);
        expect(
          selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, threadRef)?.id,
        ).toBe("browser:terminal-tab");
        expect(useBrowserHistoryStore.getState().pendingVisitsByThreadKey).toEqual({
          "thread-1": [{ url: "https://t3.chat/", at: expect.any(Number), serverHostname: null }],
        });
      } else {
        expect(openPreview).not.toHaveBeenCalled();
        expect(fallbackToBrowser).toHaveBeenCalledOnce();
        expect(readThreadPreviewState(threadRef).sessions).toEqual({});
        expect(useRightPanelStore.getState().byThreadKey).toEqual({});
        expect(useBrowserHistoryStore.getState().pendingVisitsByThreadKey).toEqual({});
      }
      expect(reportError).not.toHaveBeenCalled();
    },
  );

  it("does not mutate when saved settings cannot be read", async () => {
    const failure = new Error("saved settings unavailable");
    const defaults = await import("~/browser/browserDefaults");
    vi.spyOn(defaults, "resolveBrowserDefaults").mockRejectedValueOnce(failure);
    const openPreview = vi.fn<OpenPreviewMutation>(async () => AsyncResult.success(snapshot));
    const fallbackToBrowser = vi.fn();
    await expect(
      openTerminalLinkInPreview({
        url: "https://t3.chat/",
        threadRef,
        openPreview,
        fallbackToBrowser,
        forceBrowser: false,
      }),
    ).rejects.toBe(failure);
    expect(openPreview).not.toHaveBeenCalled();
    expect(fallbackToBrowser).not.toHaveBeenCalled();
    expect(readThreadPreviewState(threadRef).sessions).toEqual({});
    expect(useRightPanelStore.getState().byThreadKey).toEqual({});
    expect(useBrowserHistoryStore.getState().pendingVisitsByThreadKey).toEqual({});
  });
});
