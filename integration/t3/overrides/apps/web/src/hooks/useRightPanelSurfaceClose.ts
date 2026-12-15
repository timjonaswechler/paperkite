import { isApplicationProject } from "@t3tools/contracts/single-server/applications";
import { type ThreadRef } from "@t3tools/contracts/single-server";
import {
  AuthOrchestrationOperateScope,
  AuthPreviewOperateScope,
} from "@t3tools/contracts/single-server";
import { threadRef as makeThreadRef } from "@t3tools/client-runtime/single-server/references";
import { agentControlledBrowserCloseConfirmation } from "../components/ChatView.logic";
import { closePreviewSession } from "../components/preview/closePreviewSession";
import { readLocalApi } from "../localApi";
import { setActivePreviewTab, useThreadPreviewState } from "../previewStateStore";
import {
  selectActiveRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "../rightPanelStore";
import { readThreadShell } from "../state/entities";
import { preview } from "../state/preview";
import { readServerScope, useServerScope } from "../state/session";
import { threadCommands } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { useStableCallback } from "./useStableCallback";

/**
 * Closing releases preview sessions, and deletes a side chat that never ran.
 * Agent-driven browsers require confirmation.
 */
export function useRightPanelSurfaceClose(input: { readonly threadRef: ThreadRef | null }) {
  const { threadRef } = input;
  const closePreview = useAtomCommand(preview.close, "preview close");
  const deleteThread = useAtomCommand(threadCommands.delete, "side chat delete");
  const canOperatePreview = useServerScope(AuthPreviewOperateScope);
  const previewState = useThreadPreviewState(threadRef);
  const surfaces = useRightPanelStore(
    (state) => selectThreadRightPanelState(state.byThreadKey, threadRef).surfaces,
  );
  const releaseSurfaceResources = (ref: ThreadRef, surface: RightPanelSurface) => {
    // Without preview access, server state remains until an authorized close or restart.
    if (canOperatePreview && surface.kind === "preview" && surface.resourceId) {
      void closePreviewSession({
        closePreview,
        snapshot: previewState.sessions[surface.resourceId] ?? null,
        tabId: surface.resourceId,
        threadRef: ref,
      });
    }
    const target =
      surface.kind === "thread" ? readThreadShell(makeThreadRef(surface.threadId)) : null;
    if (
      surface.kind === "thread" &&
      // Only a side chat the shell still lists is thrown away with its tab; a subagent belongs to
      // its parent's work, and an unlisted side chat is already deleted.
      target?.lineage.sideChat === true &&
      !isApplicationProject(target.projectId) &&
      readServerScope(AuthOrchestrationOperateScope)
    ) {
      // The server keeps a side chat with a run or message. Reopen skips one it deleted.
      void deleteThread({
        threadId: surface.threadId,
        onlyIfUnused: true,
      });
    }
  };
  const closeAfterAgentBrowserConfirmation = (
    toClose: readonly RightPanelSurface[],
    closeSurfaces: () => void,
  ) => {
    const message = agentControlledBrowserCloseConfirmation(toClose, previewState.desktopByTabId);
    if (!message) {
      closeSurfaces();
      return;
    }
    const localApi = readLocalApi();
    if (!localApi) return;
    void localApi.dialogs
      .confirm(message, {
        variant: "destructive",
      })
      .then(
        (confirmed) => {
          if (confirmed) closeSurfaces();
        },
        () => undefined,
      );
  };
  // The active surface closes last so the panel does not flash through it.
  const finishClose = (toClose: readonly RightPanelSurface[]) => {
    if (!threadRef) return;
    const store = useRightPanelStore.getState();
    const activeId = selectThreadRightPanelState(store.byThreadKey, threadRef).activeSurfaceId;
    const ordered = toClose.toSorted(
      (left, right) => Number(left.id === activeId) - Number(right.id === activeId),
    );
    for (const surface of ordered) {
      // Releasing a browser drops its session, which prunes the tab automatically; close it
      // first so the close stays a user action that hides the panel after the last tab.
      store.closeSurface(threadRef, surface.id);
      releaseSurfaceResources(threadRef, surface);
    }
    const nextActiveSurface = selectActiveRightPanelSurface(
      useRightPanelStore.getState().byThreadKey,
      threadRef,
    );
    if (nextActiveSurface?.kind === "preview" && nextActiveSurface.resourceId) {
      setActivePreviewTab(threadRef, nextActiveSurface.resourceId);
    }
  };
  const closeSurfaces = (toClose: readonly RightPanelSurface[]) => {
    if (!threadRef) return;
    closeAfterAgentBrowserConfirmation(toClose, () => finishClose(toClose));
  };
  const closeSurface = useStableCallback((surface: RightPanelSurface) => closeSurfaces([surface]));
  const closeOtherSurfaces = useStableCallback((surface: RightPanelSurface) =>
    closeSurfaces(surfaces.filter((entry) => entry.id !== surface.id)),
  );
  const closeSurfacesToRight = useStableCallback((surface: RightPanelSurface) => {
    const surfaceIndex = surfaces.findIndex((entry) => entry.id === surface.id);
    if (surfaceIndex < 0) return;
    closeSurfaces(surfaces.slice(surfaceIndex + 1));
  });
  const closeAllSurfaces = useStableCallback(() => closeSurfaces(surfaces));
  return {
    closeSurface,
    closeOtherSurfaces,
    closeSurfacesToRight,
    closeAllSurfaces,
  };
}
