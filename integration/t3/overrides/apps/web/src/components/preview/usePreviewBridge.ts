import type {
  PreviewReportStatusInput,
  PreviewSessionSnapshot,
  ThreadId,
} from "@t3tools/contracts/single-server";
import type { DesktopPreviewTabState } from "@t3tools/contracts";
import { acquireBrowserSurfaceActivity } from "~/browser/browserSurfaceStore";
import type { DesktopPreviewOverlay } from "~/previewStateStore";
function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * Keeps a hidden guest painting behind the app while the desktop host captures it; Electron
 * composites no offscreen guest, so its screenshot or stream would otherwise never finish.
 */
export function createCaptureActivity(tabId: string) {
  let release: (() => void) | null = null;
  const update = (capturing: boolean) => {
    if (capturing && !release) release = acquireBrowserSurfaceActivity(tabId);
    else if (!capturing && release) {
      release();
      release = null;
    }
  };
  return {
    update,
    release: () => update(false),
  };
}

function projectDesktopNavStatus(
  status: DesktopPreviewTabState["navStatus"],
): PreviewSessionSnapshot["navStatus"] {
  switch (status.kind) {
    case "Idle":
      return {
        _tag: "Idle",
      };
    case "LoadFailed":
      return {
        _tag: "LoadFailed",
        url: status.url,
        title: status.title,
        code: status.code,
        description: status.description,
      };
    default:
      return {
        _tag: status.kind,
        url: status.url,
        title: status.title,
      };
  }
}
export function projectDesktopState(state: DesktopPreviewTabState): DesktopPreviewOverlay {
  const navOrigin = state.navStatus.kind === "Idle" ? null : originOf(state.navStatus.url);
  return {
    hasWebContents: state.webContentsId !== null,
    navStatus: projectDesktopNavStatus(state.navStatus),
    canGoBack: state.canGoBack,
    canGoForward: state.canGoForward,
    loading: state.navStatus.kind === "Loading",
    zoomFactor: state.zoomFactor,
    pictureInPicture: state.pictureInPicture,
    colorScheme: state.colorScheme,
    audioMuted: state.audioMuted,
    audible: state.audible,
    controller: state.controller,
    favicon: state.favicon && originOf(state.favicon.pageUrl) === navOrigin ? state.favicon : null,
  };
}
export function buildReportInput(args: {
  readonly threadId: ThreadId;
  readonly tabId: string;
  readonly state: DesktopPreviewTabState;
  readonly lastReportedUrl: string | null;
  readonly lastReportedKind: DesktopPreviewTabState["navStatus"]["kind"] | null;
  readonly lastReportedTitle: string | null;
}): {
  readonly input: PreviewReportStatusInput;
  readonly lastReportedUrl: string;
  readonly lastReportedKind: DesktopPreviewTabState["navStatus"]["kind"];
  readonly lastReportedTitle: string;
} | null {
  const { threadId, tabId, state, lastReportedUrl, lastReportedKind, lastReportedTitle } = args;
  const status = state.navStatus;
  if (status.kind === "Idle") return null;
  const sameAsLast =
    status.kind !== "LoadFailed" &&
    status.kind === lastReportedKind &&
    status.url === lastReportedUrl &&
    status.title === lastReportedTitle;
  if (sameAsLast) return null;
  const base = {
    threadId,
    tabId,
    canGoBack: state.canGoBack,
    canGoForward: state.canGoForward,
  };
  return {
    input: {
      ...base,
      navStatus: projectDesktopNavStatus(status),
    },
    lastReportedUrl: status.url,
    lastReportedKind: status.kind,
    lastReportedTitle: status.title,
  };
}
