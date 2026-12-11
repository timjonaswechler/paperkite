import { threadKey } from "@t3tools/client-runtime/single-server/references";
import {
  presentThreadShell,
  threadRuntimeIsActive,
  type PendingSubagentRequest,
  type ThreadShell,
} from "@t3tools/client-runtime/single-server/state/models";
import type { ProjectRef, ThreadRef } from "@t3tools/contracts/single-server";
import {
  isListedThreadLineage,
  isProviderNativeSubagentThread,
  OrchestrationV2ThreadShell,
  type OrchestrationV2ShellSnapshot,
  type ThreadId,
} from "@t3tools/contracts/single-server";
import * as Schema from "effect/Schema";
import { Atom } from "effect/reactivity";
import { msg } from "gt-react";
import { m as mFallback, type MessageResolver as MFunctionType } from "../i18n/messages";
import { arrayElementsEqual } from "./collections";

const EMPTY_SUBAGENT_REQUESTS: ReadonlyMap<ThreadId, never> = new Map<ThreadId, never>();
const EMPTY_THREADS: ReadonlyArray<OrchestrationV2ThreadShell> = [];
const NO_HIDDEN_THREADS: ReadonlySet<string> = new Set();
export function visibilityParentKey(thread: {
  readonly lineage: OrchestrationV2ThreadShell["lineage"];
  readonly delegatedFrom?: { readonly threadId: ThreadId } | null | undefined;
}): string | null {
  return !isListedThreadLineage(thread.lineage) && thread.lineage.parentThreadId !== null
    ? thread.lineage.parentThreadId
    : (thread.delegatedFrom?.threadId ?? null);
}
// An async question outlives the subagent's run, but once that run ends the
// parent is no longer waiting on the answer, so it stops counting as input.
// The activity run stays set when a follow-up is queued behind a blocked run;
// older servers omit it, so fall back to the latest run's status.
const isChildRunLive = (
  thread: Pick<OrchestrationV2ThreadShell, "activityRunStatus" | "status">,
) =>
  thread.activityRunStatus !== undefined
    ? thread.activityRunStatus !== null
    : thread.status === "preparing" ||
      thread.status === "starting" ||
      thread.status === "running" ||
      thread.status === "waiting";

/**
 * Whether a thread shows under its parent rather than in thread lists: a
 * subagent, a side chat, or a task a linked environment delegated here whose parent the
 * client lists (`delegatedUnderParent`, by thread key). A task whose parent
 * the client cannot list stays in the lists, so its work is never out of reach.
 */
export function isShownUnderParent(
  ref: ThreadRef,
  lineage: OrchestrationV2ThreadShell["lineage"],
  delegatedUnderParent: ReadonlySet<string>,
): boolean {
  return !isListedThreadLineage(lineage) || delegatedUnderParent.has(threadKey(ref));
}

// Subagents, side chats and tasks delegated from a listed parent have no list row,
// so an open one is represented by its nearest listed ancestor. A broken chain
// (missing or archived parent, cycle) resolves to the thread itself, which then matches no row.
export function resolveListedAncestorThreadRef(
  ref: ThreadRef,
  threads: readonly ThreadShell[],
): ThreadRef {
  const seen = new Set<string>();
  let current = ref;
  for (;;) {
    const thread = threads.find((thread) => thread.id === current.threadId);
    if (thread === undefined) return ref;
    const parent = visibilityParentKey(thread);
    if (parent === null) return current;
    if (seen.has(parent)) return ref;
    seen.add(parent);
    current = { threadId: parent as ThreadId };
  }
}

/** Provider-native
    subagents ask on their parent, so they are skipped. */
function subagentRequest(thread: OrchestrationV2ThreadShell): PendingSubagentRequest | null {
  const kind = thread.pendingRuntimeRequest?.kind;
  if (
    kind === undefined ||
    kind === "auth_refresh" ||
    (thread.lineage.relationshipToParent !== "subagent" && thread.delegatedFrom === undefined) ||
    isProviderNativeSubagentThread(thread) ||
    !isChildRunLive(thread)
  ) {
    return null;
  }
  return kind === "user_input" ? "user_input" : "approval";
}

/** A user-only card keeps its mark through roll-ups; clients see it as user_input. */
type RolledUpRequest = PendingSubagentRequest | "user_only_input";

const rolledUpRequest = (
  thread: OrchestrationV2ThreadShell,
  request: PendingSubagentRequest | null,
): RolledUpRequest | null =>
  request === "user_input" && thread.pendingRuntimeRequest?.userOnly === true
    ? "user_only_input"
    : request;

/** A side chat asks its user directly, so questions roll up to the parent as well as approvals. */
function sideChatRequest(thread: OrchestrationV2ThreadShell): PendingSubagentRequest | null {
  const kind = thread.pendingRuntimeRequest?.kind;
  if (kind === undefined || kind === "auth_refresh" || thread.lineage.sideChat !== true) {
    return null;
  }
  return kind === "user_input" ? "user_input" : "approval";
}

const asksParent = (thread: OrchestrationV2ThreadShell) =>
  subagentRequest(thread) !== null || sideChatRequest(thread) !== null;

/**
 * The threads to flag for a subagent's live approval, up its
 * subagent chain and through a side chat to its parent. `delegated` are tasks this
 * environment's threads delegated to linked environments, with what each one, or its
 * own subagents, asks.
 */
function pendingSubagentRequestsByThread(
  threads: ReadonlyArray<OrchestrationV2ThreadShell>,
  delegated: ReadonlyArray<{
    readonly parentThreadId: ThreadId;
    readonly request: RolledUpRequest;
  }> = [],
): ReadonlyMap<ThreadId, RolledUpRequest> {
  const requests = new Map<ThreadId, RolledUpRequest>();
  let byId: ReadonlyMap<ThreadId, OrchestrationV2ThreadShell> | undefined;
  const flag = (firstParentId: ThreadId | null, request: RolledUpRequest, seen: Set<ThreadId>) => {
    // The coordinator answers child questions; approvals and user-only cards need the user.
    if (request === "user_input") return;
    byId ??= new Map(threads.map((thread) => [thread.id, thread] as const));
    let parentId = firstParentId;
    while (parentId !== null && !seen.has(parentId)) {
      seen.add(parentId);
      if (requests.get(parentId) !== "approval") requests.set(parentId, request);
      const parent = byId.get(parentId);
      parentId =
        parent?.lineage.relationshipToParent === "subagent" || parent?.lineage.sideChat === true
          ? parent.lineage.parentThreadId
          : null;
    }
  };
  for (const child of threads) {
    const parentId = child.lineage.parentThreadId;
    if (child.lineage.sideChat === true) {
      const request = sideChatRequest(child);
      if (parentId !== null && request !== null && requests.get(parentId) !== "approval") {
        requests.set(parentId, request);
      }
      continue;
    }
    if (child.lineage.relationshipToParent !== "subagent") continue;
    const request = rolledUpRequest(child, subagentRequest(child));
    if (request !== null) flag(parentId, request, new Set([child.id]));
  }
  for (const task of delegated) flag(task.parentThreadId, task.request, new Set());
  return requests.size === 0 ? EMPTY_SUBAGENT_REQUESTS : requests;
}

const sameRequests = (
  left: ReadonlyMap<ThreadId, RolledUpRequest>,
  right: ReadonlyMap<ThreadId, RolledUpRequest>,
) =>
  left.size === right.size &&
  [...right].every(([threadId, request]) => left.get(threadId) === request);

export function childThreadInputsTitle(
  children: ReadonlyArray<Pick<ThreadShell, "hasPendingApprovals" | "lineage">>,
  resolve: MFunctionType = mFallback,
): string {
  const approvals = children.filter((child) => child.hasPendingApprovals).length;
  const need = approvals === 0 ? "input" : approvals === children.length ? "approval" : "you";
  const sideChats = children.filter((child) => child.lineage.sideChat === true).length;
  const kind = sideChats === children.length ? "sideChat" : sideChats === 0 ? "subagent" : "thread";
  const count = children.length;
  if (count === 1) {
    return resolve(
      msg(
        "{kind, select, sideChat {{need, select, input {Side chat needs input} approval {Side chat needs approval} other {Side chat needs you}}} other {{need, select, input {Subagent needs input} approval {Subagent needs approval} other {Subagent needs you}}}}",
        { kind, need },
      ),
    );
  }
  return resolve(
    msg(
      "{kind, select, sideChat {{need, select, input {{count} side chats need input} approval {{count} side chats need approval} other {{count} side chats need you}}} subagent {{need, select, input {{count} subagents need input} approval {{count} subagents need approval} other {{count} subagents need you}}} other {{need, select, input {{count} threads need input} approval {{count} threads need approval} other {{count} threads need you}}}}",
      { kind, need, count: String(count) },
    ),
  );
}

const sameWireThreadShell = Schema.toEquivalence(OrchestrationV2ThreadShell);

// While a run streams, the server bumps the shell's timestamps, item counts and
// latest message several times a second. Only the zero crossing of the counts
// says anything (whether the thread has started). Once the run stops every
// field counts again, so snooze wakes and failure times read the current value.
function sameApartFromStreaming(previous: ThreadShell, next: ThreadShell): boolean {
  if (
    previous.pendingSubagentRequest !== next.pendingSubagentRequest ||
    !threadRuntimeIsActive(next.runtime)
  ) {
    return false;
  }
  const before = previous.source;
  const after = next.source;
  return (
    before.itemCount > 0 === after.itemCount > 0 &&
    before.visibleItemCount > 0 === after.visibleItemCount > 0 &&
    sameWireThreadShell(
      {
        ...before,
        updatedAt: after.updatedAt,
        itemCount: after.itemCount,
        visibleItemCount: after.visibleItemCount,
        latestVisibleMessage: after.latestVisibleMessage,
      },
      after,
    )
  );
}

export function createThreadShellAtoms(input: {
  readonly snapshotAtom: Atom.Atom<OrchestrationV2ShellSnapshot | null>;
  readonly hiddenThreadTagsAtom: Atom.Atom<ReadonlyArray<string> | null>;
}) {
  const projected = new WeakMap<
    OrchestrationV2ThreadShell,
    Map<PendingSubagentRequest | null, ThreadShell>
  >();
  const present = (
    thread: OrchestrationV2ThreadShell,
    requests: ReadonlyMap<ThreadId, PendingSubagentRequest>,
  ): ThreadShell => {
    let versions = projected.get(thread);
    if (versions === undefined) {
      versions = new Map();
      projected.set(thread, versions);
    }
    const request = requests.get(thread.id) ?? null;
    let value = versions.get(request);
    if (value === undefined) {
      value = presentThreadShell(thread, request);
      versions.set(request, value);
    }
    return value;
  };
  const threadsAtom = Atom.make((get) => get(input.snapshotAtom)?.threads ?? EMPTY_THREADS);
  const threadIndexAtom = Atom.make(
    (get) => new Map(get(threadsAtom).map((thread) => [thread.id, thread])),
  );
  const pendingSubagentRequestsAtom = Atom.make((get) => {
    const rolled = pendingSubagentRequestsByThread(get(threadsAtom));
    const next = new Map<ThreadId, PendingSubagentRequest>();
    for (const [id, request] of rolled)
      next.set(id, request === "user_only_input" ? "user_input" : request);
    const previous = get.self<ReadonlyMap<ThreadId, PendingSubagentRequest>>();
    if (previous._tag === "Some" && sameRequests(previous.value, next)) return previous.value;
    return next;
  });
  const threadRefsAtom = Atom.make((get): ReadonlyArray<ThreadRef> => {
    const next = get(threadsAtom).map((thread) => ({ threadId: thread.id }));
    const previous = get.self<ReadonlyArray<ThreadRef>>();
    return previous._tag === "Some" &&
      previous.value.length === next.length &&
      previous.value.every((ref, i) => ref.threadId === next[i]?.threadId)
      ? previous.value
      : next;
  });
  const threadShellAtomFamily = Atom.family((threadId: ThreadId) =>
    Atom.make((get) => {
      const source = get(threadIndexAtom).get(threadId);
      return source === undefined ? null : present(source, get(pendingSubagentRequestsAtom));
    }),
  );
  const quietThreadShellAtomFamily = Atom.family((id: ThreadId) => {
    let previous: ThreadShell | null = null;
    return Atom.make((get) => {
      const next = get(threadShellAtomFamily(id));
      if (previous !== null && next !== null && sameApartFromStreaming(previous, next))
        return previous;
      previous = next;
      return next;
    });
  });
  const stableList = (
    read: (get: Atom.AtomContext) => ReadonlyArray<ThreadShell>,
    equal = arrayElementsEqual<ThreadShell>,
  ) => {
    let previous: ReadonlyArray<ThreadShell> = [];
    return Atom.make((get) => {
      const next = read(get);
      if (!equal(previous, next)) previous = next;
      return previous;
    });
  };
  const threadShellsAtom = stableList((get) => {
    const requests = get(pendingSubagentRequestsAtom);
    return get(threadsAtom).map((thread) => present(thread, requests));
  });
  const hiddenThreadKeysAtom = Atom.make((get): ReadonlySet<string> => {
    const tags = get(input.hiddenThreadTagsAtom);
    if (tags === null) return NO_HIDDEN_THREADS;
    const byId = get(threadIndexAtom);
    const visited = new Map<string, boolean>();
    const hidden = (id: string): boolean => {
      const known = visited.get(id);
      if (known !== undefined) return known;
      const thread = byId.get(id as ThreadId);
      if (thread === undefined) return true;
      visited.set(id, false);
      const parent = visibilityParentKey(thread);
      const result =
        parent !== null ? hidden(parent) : tags.some((tag) => thread.tags?.includes(tag) === true);
      visited.set(id, result);
      return result;
    };
    const next = new Set(
      get(threadsAtom)
        .filter((thread) => hidden(thread.id))
        .map((thread) => thread.id),
    );
    const previous = get.self<ReadonlySet<string>>();
    return previous._tag === "Some" &&
      previous.value.size === next.size &&
      [...next].every((id) => previous.value.has(id))
      ? previous.value
      : next;
  });
  const serverHidingAtom = Atom.make((get) => get(input.hiddenThreadTagsAtom) !== null);
  const visibleThreadShellsAtom = stableList((get) => {
    const hidden = get(hiddenThreadKeysAtom);
    return get(threadShellsAtom).filter((thread) => !hidden.has(thread.id));
  });
  const quietThreadShellsAtom = stableList((get) => {
    const hidden = get(hiddenThreadKeysAtom);
    return get(threadRefsAtom).flatMap((ref) => {
      if (hidden.has(ref.threadId)) return [];
      const shell = get(quietThreadShellAtomFamily(ref.threadId));
      return shell === null ? [] : [shell];
    });
  });
  const delegatedUnderParentAtom = Atom.make((get): ReadonlySet<string> => {
    const index = get(threadIndexAtom);
    return new Set(
      get(threadsAtom)
        .filter(
          (thread) =>
            thread.delegatedFrom !== undefined &&
            index.get(thread.delegatedFrom.threadId)?.archivedAt === null,
        )
        .map((thread) => thread.id),
    );
  });
  const navigationThreadShellsAtom = stableList((get) => {
    const delegated = get(delegatedUnderParentAtom);
    return get(visibleThreadShellsAtom).filter(
      (thread) =>
        thread.archivedAt === null &&
        !isShownUnderParent({ threadId: thread.id }, thread.lineage, delegated),
    );
  });
  const childThreadInputsAtomFamily = Atom.family((id: ThreadId) =>
    stableList(
      (get) => {
        const threads = get(threadsAtom);
        const pending = [id];
        const seen = new Set<ThreadId>([id]);
        const result: ThreadShell[] = [];
        for (const parent of pending)
          for (const thread of threads) {
            if (seen.has(thread.id) || visibilityParentKey(thread) !== parent) continue;
            seen.add(thread.id);
            pending.push(thread.id);
            if (asksParent(thread)) result.push(present(thread, get(pendingSubagentRequestsAtom)));
          }
        return result;
      },
      (left, right) =>
        left.length === right.length &&
        left.every(
          (thread, index) =>
            thread.id === right[index]?.id &&
            thread.title === right[index]?.title &&
            thread.hasPendingApprovals === right[index]?.hasPendingApprovals,
        ),
    ),
  );
  const sideChatsAtomFamily = Atom.family((id: ThreadId) =>
    stableList(
      (get) =>
        get(threadShellsAtom).filter(
          (thread) => thread.lineage.sideChat === true && thread.lineage.parentThreadId === id,
        ),
      (left, right) =>
        left.length === right.length &&
        left.every(
          (thread, index) =>
            thread.id === right[index]?.id &&
            thread.title === right[index]?.title &&
            thread.hasPendingApprovals === right[index]?.hasPendingApprovals &&
            thread.hasPendingUserInput === right[index]?.hasPendingUserInput &&
            thread.pendingSubagentRequest === right[index]?.pendingSubagentRequest,
        ),
    ),
  );
  const threadShellsForProjectRefsAtomFamily = Atom.family((key: string) => {
    const ids = new Set(JSON.parse(key) as string[]);
    return stableList((get) => get(threadShellsAtom).filter((thread) => ids.has(thread.projectId)));
  });
  return {
    threadsAtom,
    threadIndexAtom,
    threadRefsAtom,
    threadShellsAtom,
    visibleThreadShellsAtom,
    hiddenThreadKeysAtom,
    serverHidingAtom,
    quietThreadShellsAtom,
    navigationThreadShellsAtom,
    delegatedUnderParentAtom,
    pendingSubagentRequestsAtom,
    threadShellAtom: (ref: ThreadRef) => threadShellAtomFamily(ref.threadId),
    quietThreadShellAtom: (ref: ThreadRef) => quietThreadShellAtomFamily(ref.threadId),
    childThreadInputsAtom: (ref: ThreadRef) => childThreadInputsAtomFamily(ref.threadId),
    sideChatsAtom: (ref: ThreadRef) => sideChatsAtomFamily(ref.threadId),
    threadShellsForProjectRefsAtom: (refs: ReadonlyArray<ProjectRef>) =>
      threadShellsForProjectRefsAtomFamily(JSON.stringify(refs.map((ref) => ref.projectId).sort())),
  };
}
