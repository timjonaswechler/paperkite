import type { ThreadRef } from "@t3tools/contracts/single-server";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { m } from "~/i18n/messages";
import {
  projectRef as makeProjectRef,
  threadRef as makeThreadRef,
} from "@t3tools/client-runtime/single-server/references";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/single-server/state/runtime";
import { promptLinkAppPath } from "@t3tools/shared/promptLinks";
import { useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef } from "react";
import { openFileInPreview, openUrlInPreview } from "../../browser/openFileInPreview";
import { isPreviewAvailableFor } from "../../browser/previewRuntime";
import { isWebUrl } from "../../browser/webUrl";
import { useComposerDraftStore } from "../../composerDraftStore";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useScratchProject } from "../../hooks/useScratchProject";
import { selectActiveRightPanelSurface, useRightPanelStore } from "../../rightPanelStore";
import { resolveThreadRouteTarget } from "../../threadRoutes";
import { asset } from "../../state/assets";
import { useServerHttpBaseUrl, useServer } from "../../state/environments";
import { preview } from "../../state/preview";
import { useAtomCommand } from "../../state/use-atom-command";
import { useAtomQueryRunner } from "../../state/use-atom-query-runner";
import { stackedThreadToast, toastManager } from "../ui/toast";

/**
 * HTML files are served by this machine's environment, so only its threads can
 * take them.
 */
function threadShowingBrowser(routeParams: Record<string, string | undefined>): ThreadRef | null {
  const target = resolveThreadRouteTarget(routeParams);
  if (target === null) return null;
  let threadRef = target.kind === "server" ? target.threadRef : null;
  if (target.kind === "draft") {
    const session = useComposerDraftStore.getState().getDraftSession(target.draftId);
    if (!session || session.promotedTo) return null;
    threadRef = makeThreadRef(session.threadId);
  }
  if (threadRef === null || !isPreviewAvailableFor()) return null;
  const surface = selectActiveRightPanelSurface(
    useRightPanelStore.getState().byThreadKey,
    threadRef,
  );
  return surface?.kind === "preview" ? threadRef : null;
}
export function DesktopWebLinkCoordinator() {
  const router = useRouter();
  const gt = useGT();
  const primaryEnvironment = useServer();
  const { openScratchProject } = useScratchProject();
  const openThread = useNewThreadHandler();
  const openPreview = useAtomCommand(preview.open, {
    reportFailure: false,
  });
  const createAssetUrl = useAtomQueryRunner(asset.createUrl, {
    reportFailure: false,
    refresh: true,
  });
  const httpBaseUrl = useServerHttpBaseUrl();
  const queueRef = useRef(Promise.resolve());
  const webLinks = window.desktopBridge?.webLinks;
  const ready =
    webLinks !== undefined &&
    primaryEnvironment.connection.phase === "connected" &&
    primaryEnvironment.serverConfig !== null;
  const reportFailure = (url: string, description = url) =>
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: gt("Could not open the link"),
        description,
      }),
    );
  const startThread = async (url: string): Promise<ThreadRef | null> => {
    const project = await openScratchProject(gt("Could not open the link"));
    if (!project) return null;
    const opened = await openThread(makeProjectRef(project.id));
    if (!opened) {
      reportFailure(url);
      return null;
    }
    const threadRef = makeThreadRef(opened.threadId);
    useRightPanelStore.getState().requestMaximize(threadRef);
    return threadRef;
  };
  const openInBrowser = useEffectEvent(async (url: string) => {
    const routeParams = router.state.matches.at(-1)?.params ?? {};
    const isFile = url.startsWith("file:");
    // Only this machine's environment serves files, so fail before starting a thread.
    if (isFile && httpBaseUrl === null) {
      reportFailure(url);
      return;
    }
    const threadRef = threadShowingBrowser(routeParams) ?? (await startThread(url));
    if (threadRef === null) return;
    const result = isFile
      ? httpBaseUrl === null
        ? null
        : await openFileInPreview({
            threadRef,
            filePath: decodeURIComponent(new URL(url).pathname),
            workspaceRoot: undefined,
            httpBaseUrl,
            createAssetUrl,
            openPreview,
          })
      : await openUrlInPreview({
          threadRef,
          url,
          openPreview,
        });
    if (result === null) {
      reportFailure(url);
      return;
    }
    if (result._tag === "Failure") {
      const error = squashAtomCommandFailure(result);
      reportFailure(url, thrownErrorMessage(error, m) ?? url);
    }
  });
  const openLink = useEffectEvent(async (url: string) => {
    const appPath = promptLinkAppPath(url);
    if (appPath !== null) {
      await router.navigate({
        href: appPath,
      });
      return;
    }
    if (!url.startsWith("file:") && !isWebUrl(url)) {
      // Reject unsupported schemes before creating a thread; never echo embedded credentials.
      reportFailure(url, gt("Could not open the link"));
      return;
    }
    await openInBrowser(url);
  });
  const receiveLink = useEffectEvent((url: string) => {
    queueRef.current = queueRef.current.then(() => openLink(url)).catch(() => undefined);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to desktop web link opens over the bridge and marks the renderer ready
  useEffect(() => {
    if (!ready || webLinks === undefined) return;
    let subscribed = true;
    const unsubscribe = webLinks.onOpen(receiveLink);
    queueMicrotask(() => {
      if (subscribed) void webLinks.setReady(true).catch(() => undefined);
    });
    return () => {
      subscribed = false;
      void webLinks.setReady(false).catch(() => undefined);
      unsubscribe();
    };
  }, [ready, webLinks]);
  return null;
}
