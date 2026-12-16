import { useAtomValue } from "@effect/atom-react";
import {
  threadRef as makeThreadRef,
  threadKey,
} from "@t3tools/client-runtime/single-server/references";

import {
  ThreadId,
  isListedThreadLineage,
  type ProjectId,
  type ThreadRef,
} from "@t3tools/contracts/single-server";
import { Navigate, useNavigate } from "@tanstack/react-router";
import * as Option from "effect/Option";

import { T } from "gt-react";
import { useEffect, useState } from "react";

import { useComposerDraftStore } from "../composerDraftStore";
import { ApplicationWorkspace } from "../paperkite/ApplicationWorkspace";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useSidebarPendingFileDropStore } from "../sidebarPendingFileDropStore";
import { useQuietThreadShell, useServerHiding, useThreadRefs } from "../state/entities";
import { serverUnreachableAtom } from "../state/presentation";

import { useServerShellStatus } from "../state/shell";
import { threadFamilies, threadShells, useThreadState } from "../state/threads";
import {
  buildThreadRouteParams,
  isThreadRouteSnapshotAuthoritative,
  resolveThreadRouteRenderState,
  type ThreadRouteTarget,
} from "../threadRoutes";
import ChatView from "./ChatView";
import { BackgroundThreadContext, HiddenThreadContext } from "./chat/backgroundThread";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "./ui/empty";
import { SidebarInset } from "./ui/sidebar";

/**
 * Keeps the family of an open thread the shell leaves out (an older settled thread) in the shell
 * rows until the route leaves it, so every reader of its shell row finds it.
 */
export function useOpenThreadFamily(threadRef: ThreadRef | null, missing: boolean) {
  const key = threadRef === null ? null : threadKey(threadRef);
  // Sticks to the route thread, so the row the family brings in does not release it.
  const [mountedKey, setMountedKey] = useState<string | null>(null);
  const nextKey = missing || mountedKey === key ? key : null;
  if (nextKey !== mountedKey) setMountedKey(nextKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the open thread's family in the thread family registry until the route leaves it
  useEffect(() => {
    const ref = mountedKey === null ? null : makeThreadRef(ThreadId.make(mountedKey));
    if (ref === null) return;
    return threadFamilies.mount(appAtomRegistry, ref.threadId);
  }, [mountedKey]);
}

/**
 * Unkeyed so navigating between server threads reuses one ChatView. Rendered by the `_chat`
 * layout, since an element only survives a route swap when the same parent renders it. Draft
 * promotion runs in the draft store; this only follows the redirect it leaves behind.
 * `background` keeps the thread mounted, inert and in place under Settings or Usage.
 */
export function ThreadRouteView({
  target,
  background = false,
}: {
  target: ThreadRouteTarget | null;
  background?: boolean;
}) {
  const navigate = useNavigate();

  const draftId = target?.kind === "draft" ? target.draftId : null;
  const draftSession = useComposerDraftStore((store) =>
    draftId === null ? null : store.getDraftSession(draftId),
  );
  const draftRedirect = useComposerDraftStore((store) =>
    draftId === null ? null : store.getPromotedDraftRedirect(draftId),
  );
  const serverThreadRef = target?.kind === "server" ? target.threadRef : null;
  const serverThreadShell = useQuietThreadShell(serverThreadRef);
  const shellStatus = useServerShellStatus();
  const serverThreadRefs = useThreadRefs();
  const serverUnreachable = useAtomValue(serverUnreachableAtom);
  const bootstrapComplete = isThreadRouteSnapshotAuthoritative(shellStatus);
  const draftThread = useComposerDraftStore((store) =>
    serverThreadRef ? store.getDraftThreadByRef(serverThreadRef) : null,
  );
  // Reached from the sidebar before finalize, the thread still has its draft.
  const serverThreadDraftId = useComposerDraftStore((store) =>
    serverThreadRef ? store.getDraftIdByRef(serverThreadRef) : null,
  );
  // The ChatView that carried a draft keeps its key through the redirect to its thread, and only
  // until the route leaves that thread, so later visits reuse the shared unkeyed ChatView.
  const [handoffKey, setHandoffKey] = useState<{ threadKey: string; key: string } | null>(null);
  const nextHandoffKey =
    draftId !== null && draftSession === null && draftRedirect
      ? handoffKey?.key === draftId
        ? handoffKey
        : { threadKey: threadKey(draftRedirect), key: draftId }
      : serverThreadRef && handoffKey?.threadKey === threadKey(serverThreadRef)
        ? handoffKey
        : serverThreadRef && serverThreadDraftId
          ? { threadKey: threadKey(serverThreadRef), key: serverThreadDraftId }
          : null;
  if (nextHandoffKey !== handoffKey) {
    setHandoffKey(nextHandoffKey);
  }
  const serverHasDraftThreads = useComposerDraftStore(
    (store) => serverThreadRef !== null && Object.keys(store.draftThreadsByThreadKey).length > 0,
  );
  // Until the shell lists the thread, its own load (HTTP, then the socket)
  // decides whether it exists. Read only then: once listed, ChatView keeps
  // this stream open and its updates need not re-render the route.
  const unlistedThreadRef =
    serverThreadRef !== null && serverThreadShell === null && draftThread === null
      ? serverThreadRef
      : null;
  const unlistedThreadDetail = useThreadState(unlistedThreadRef);
  useOpenThreadFamily(serverThreadRef, bootstrapComplete && unlistedThreadRef !== null);
  const hiddenKeys = useAtomValue(threadShells.hiddenThreadKeysAtom);
  const unlistedThread = Option.getOrNull(Option.map(unlistedThreadDetail.data, (p) => p.thread));
  const unlistedParentKey =
    unlistedThreadRef === null || unlistedThread === null
      ? null
      : !isListedThreadLineage(unlistedThread.lineage) &&
          unlistedThread.lineage.parentThreadId !== null
        ? unlistedThread.lineage.parentThreadId
        : (unlistedThread.delegatedFrom?.threadId ?? null);
  const unlistedParentShell = useQuietThreadShell(
    unlistedParentKey === null ? null : makeThreadRef(ThreadId.make(unlistedParentKey)),
  );
  const hidingAnywhere = useServerHiding();
  const draftRedirectShell = useQuietThreadShell(draftRedirect ?? null);
  const hiddenByTagFilter = serverThreadRef !== null && hiddenKeys.has(threadKey(serverThreadRef));
  // Cached detail can predate a tag or an archive, so while hiding an off-shell thread opens only
  // as the child of a loaded, visible parent (lineage never changes); anything else stays closed.
  const offShellBlocked =
    hidingAnywhere &&
    unlistedThreadRef !== null &&
    !(
      unlistedParentKey !== null &&
      unlistedParentShell !== null &&
      !hiddenKeys.has(unlistedParentKey)
    );
  const renderState = resolveThreadRouteRenderState({
    bootstrapComplete,
    serverThreadExists: serverThreadShell !== null,
    serverThreadDeleted: serverThreadShell?.deletedAt != null,
    unlistedThreadDetail,
    draftThreadExists: draftThread !== null,
    serverUnreachable,
  });
  const serverHasAnyThreads = serverThreadRefs.length > 0 || serverHasDraftThreads;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears pending file drops and navigates the router home once a server thread is confirmed missing
  useEffect(() => {
    if (target?.kind !== "server" || !bootstrapComplete) {
      return;
    }
    if (renderState === "missing") {
      const { clearPendingFileDropsForThread } = useSidebarPendingFileDropStore.getState();
      clearPendingFileDropsForThread(target.threadRef);
      if (serverHasAnyThreads && !background) {
        void navigate({ to: "/", replace: true });
      }
    }
  }, [background, bootstrapComplete, serverHasAnyThreads, navigate, renderState, target]);

  if (!target) return <ApplicationWorkspace background={background} />;

  // Resolve the workspace from the same record that supplies the view. A missing
  // shell row can still be an application draft or an older, fully loaded thread.
  let projectId: ProjectId | undefined;
  let view: React.ReactNode = null;
  let redirect: React.ReactNode = null;
  if (target.kind === "draft") {
    if (draftSession && hiddenKeys.has(threadKey({ threadId: draftSession.threadId }))) {
      // A draft whose thread is already live and hidden (mid-promotion): never mount it.
      redirect = <Navigate to="/" replace />;
    } else if (draftSession) {
      projectId = draftSession.projectId;
      view = (
        <ChatView
          key={target.draftId}
          draftId={target.draftId}
          threadId={draftSession.threadId}
          routeKind="draft"
          forceExpandedMobileComposer
        />
      );
    } else if (draftRedirect && hiddenKeys.has(threadKey(draftRedirect))) {
      // Back to a promoted draft whose thread is now hidden: never mount it.
      redirect = <Navigate to="/" replace />;
    } else if (draftRedirect) {
      if (draftRedirectShell) {
        projectId = draftRedirectShell.projectId;
        // Same slot and key as the server route renders, so the swap keeps this instance.
        view = (
          <ChatView key={target.draftId} threadId={draftRedirect.threadId} routeKind="server" />
        );
      }
      redirect = (
        <Navigate to="/threads/$threadId" params={buildThreadRouteParams(draftRedirect)} replace />
      );
    } else {
      redirect = <Navigate to="/" replace />;
    }
  } else if (renderState === "unreachable") {
    view = <UnreachableServerState />;
  } else if (hiddenByTagFilter) {
    redirect = <Navigate to="/" replace />;
  } else if (offShellBlocked) {
    // Before the shell bootstraps, a listed visible thread can still look off-shell.
    if (bootstrapComplete && unlistedThread !== null) redirect = <Navigate to="/" replace />;
  } else if (renderState === "ready" || (renderState === "loading" && serverThreadShell !== null)) {
    projectId = serverThreadShell?.projectId ?? draftThread?.projectId ?? unlistedThread?.projectId;
    view = (
      <ChatView key={nextHandoffKey?.key} threadId={target.threadRef.threadId} routeKind="server" />
    );
  }

  return (
    <ApplicationWorkspace background={background} routeProject={projectId}>
      <SidebarInset
        className="h-svh min-h-0 overflow-hidden overscroll-y-none md:h-dvh"
        inert={background}
      >
        <BackgroundThreadContext value={background}>
          <HiddenThreadContext value={background}>{view}</HiddenThreadContext>
        </BackgroundThreadContext>
        {background ? null : redirect}
      </SidebarInset>
    </ApplicationWorkspace>
  );
}

function UnreachableServerState() {
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyTitle>
          <T>Thread unavailable</T>
        </EmptyTitle>
        <EmptyDescription>
          <T>Could not open the link</T>
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
