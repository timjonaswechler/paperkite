import { useState } from "react";
import { type ThreadRef } from "@t3tools/contracts/single-server";
import { useAtomMount } from "@effect/atom-react";
import { threadKey as threadRefKey } from "@t3tools/client-runtime/single-server/references";
import { createThreadVisitTracker } from "@t3tools/client-runtime/single-server/state/thread-visits";
import { Atom } from "effect/reactivity";
import { serverConnection } from "../../connection/catalog";
import { getDocumentActivity, subscribeDocumentActivity } from "../../lib/documentActivity";
import { useUiStateStore } from "../../uiStateStore";
import { threadShells, threadCommands } from "../../state/threads";
const isDocumentViewed = () => {
  const activity = getDocumentActivity();
  return activity.visible && activity.focused;
};
const documentViewedAtom = Atom.make((get) => {
  get.addFinalizer(subscribeDocumentActivity(() => get.setSelf(isDocumentViewed())));
  return isDocumentViewed();
}).pipe(Atom.withLabel("document-viewed"));
const createTracker = () =>
  createThreadVisitTracker({
    threadShellAtom: threadShells.threadShellAtom,
    sessionGenerationAtom: serverConnection.generationAtom,
    visit: threadCommands.visit,
    markLocalVisit: (ref, visitedAt) =>
      useUiStateStore.getState().markThreadVisited(threadRefKey(ref), visitedAt),
    viewingAtom: documentViewedAtom,
  });

// The visit watermark is the one part of the chat view that follows the
// shell's updatedAt, which ticks while a run streams. The tracker subscribes to
// it outside React, so ChatView keeps reading the quiet shell.
export function ThreadVisitWatermark(props: { readonly threadRef: ThreadRef }) {
  // A previous mount can still be awaiting registry cleanup on a quick A → B → A.
  return <ActiveVisit key={props.threadRef.threadId} threadRef={props.threadRef} />;
}

function ActiveVisit({ threadRef }: { readonly threadRef: ThreadRef }) {
  const [tracker] = useState(() => createTracker()(threadRef));
  useAtomMount(tracker);
  return null;
}
