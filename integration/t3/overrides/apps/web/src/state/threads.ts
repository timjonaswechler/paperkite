import { useAtomValue } from "@effect/atom-react";
import { createChildThreadApprovalsAtom } from "@t3tools/client-runtime/single-server/state/thread-requests";
import { createThreadFamilyAtoms } from "@t3tools/client-runtime/single-server/state/threadFamilies";
import {
  createThreadStateAtoms,
  EMPTY_THREAD_STATE,
  type ThreadState,
} from "@t3tools/client-runtime/single-server/state/threads";
import type { ThreadRef } from "@t3tools/contracts/single-server";
import { AsyncResult, Atom } from "effect/reactivity";
import { connectionAtomRuntime } from "../connection/runtime";
import { createOlderSettledThreadAtoms } from "./olderSettledThreads";
import { createRunningThreadKeepAliveAtom } from "./runningThreads";
import { serverSettingsAtom } from "./server";
import { serverShell } from "./shell";
import { createThreadCommands } from "./threadCommands";
import { createThreadDetailAtoms } from "./threadDetails";
import { createThreadShellAtoms } from "./threadShells";

export const olderSettledThreads = createOlderSettledThreadAtoms(
  connectionAtomRuntime,
  serverShell.stateValueAtom,
);
export const threadFamilies = createThreadFamilyAtoms(connectionAtomRuntime, {
  shellStateValueAtom: serverShell.stateValueAtom,
});
export const threadState = createThreadStateAtoms(connectionAtomRuntime);
export const threadDetails = createThreadDetailAtoms(threadState.stateAtom);
export const threadCommands = createThreadCommands(threadFamilies.snapshotAtom);
export const threadShells = createThreadShellAtoms({
  snapshotAtom: threadCommands.snapshotAtom,
  hiddenThreadTagsAtom: Atom.make((get) => {
    const settings = get(serverSettingsAtom);
    if (!settings.hideTaggedThreads) return null;
    const tags = settings.hiddenThreadTags.map((tag) => tag.trim()).filter(Boolean);
    return tags.length > 0 ? tags : null;
  }),
});
export const childThreadApprovalsAtom = createChildThreadApprovalsAtom({
  childThreadInputsAtom: threadShells.childThreadInputsAtom,
  pendingRequestsAtom: threadDetails.pendingRequestsAtom,
});
const emptyThreadStateAtom = Atom.make(AsyncResult.success(EMPTY_THREAD_STATE));
export function useThreadState(ref: ThreadRef | null): ThreadState {
  return AsyncResult.getOrElse(
    useAtomValue(ref === null ? emptyThreadStateAtom : threadState.stateAtom(ref.threadId)),
    () => EMPTY_THREAD_STATE,
  );
}
export { createRunningThreadKeepAliveAtom } from "./runningThreads";

export const runningThreadKeepAliveAtom = createRunningThreadKeepAliveAtom({
  threadsAtom: threadShells.threadsAtom,
  stateAtom: threadState.stateAtom,
});
