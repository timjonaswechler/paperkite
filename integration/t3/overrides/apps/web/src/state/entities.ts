import { useAtomValue } from "@effect/atom-react";
import { threadKey } from "@t3tools/client-runtime/single-server/references";
import type {
  Project,
  Thread,
  ThreadShell,
  ThreadStructure,
  ThreadStructureModel,
  ThreadStructureVisibleTurnItem,
} from "@t3tools/client-runtime/single-server/state/models";
import type { ThreadCheckpointSummary } from "@t3tools/client-runtime/single-server/state/thread-checkpoints";
import {
  EMPTY_THREAD_HISTORY_META,
  type ThreadHistoryMeta,
  type ThreadStatus,
} from "@t3tools/client-runtime/single-server/state/threads";
import type {
  NodeId,
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2ThreadShell,
  ProjectRef,
  ThreadId,
  ThreadRef,
  TurnItemId,
} from "@t3tools/contracts/single-server";
import type * as DateTime from "effect/DateTime";
import { Atom } from "effect/reactivity";
import { msg } from "gt-react";
import { m } from "../i18n/messages";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { arrayElementsEqual } from "./collections";
import { projects } from "./projects";
import { readServerConfig, serverConfigAtom, useServerConfig } from "./server";
import { serverProjectSnapshotReadyAtom, serverShellBootstrappedAtom } from "./shell";
import { threadDetails, threadShells } from "./threads";
import { waitForAtomValue } from "./waitForAtomValue";

const EMPTY_THREAD_REFS: ReadonlyArray<ThreadRef> = Object.freeze([]);
const EMPTY_VISIBLE_TURN_ITEMS: ReadonlyArray<OrchestrationV2ProjectedTurnItem> = Object.freeze([]);

const EMPTY_PROJECT_ATOM = Atom.make<Project | null>(null).pipe(
  Atom.withLabel("web-project:empty"),
);
const EMPTY_THREAD_REFS_ATOM = Atom.make(EMPTY_THREAD_REFS).pipe(
  Atom.withLabel("web-thread-refs:empty"),
);
const EMPTY_THREAD_SHELLS_ATOM = Atom.make<ReadonlyArray<ThreadShell>>(Object.freeze([])).pipe(
  Atom.withLabel("web-thread-shells:empty"),
);
const EMPTY_THREAD_SHELL_ATOM = Atom.make<ThreadShell | null>(null).pipe(
  Atom.withLabel("web-thread-shell:empty"),
);
const EMPTY_THREAD_PROJECTION_ATOM = Atom.make<Thread | null>(null).pipe(
  Atom.withLabel("web-thread-projection:empty"),
);
const EMPTY_THREAD_STATUS_ATOM = Atom.make<ThreadStatus>("empty").pipe(
  Atom.withLabel("web-thread-status:empty"),
);
const EMPTY_VISIBLE_TURN_ITEMS_ATOM = Atom.make(EMPTY_VISIBLE_TURN_ITEMS).pipe(
  Atom.withLabel("web-thread-visible-turn-items:empty"),
);
const EMPTY_CHECKPOINT_SUMMARIES_ATOM = Atom.make<ReadonlyArray<ThreadCheckpointSummary>>(
  Object.freeze([]),
).pipe(Atom.withLabel("web-thread-checkpoint-summaries:empty"));
const EMPTY_ASSISTANT_MESSAGE_TEXT_ATOM = Atom.make<string | null>(null).pipe(
  Atom.withLabel("web-assistant-message-text:empty"),
);
const EMPTY_LAST_VISITED_AT_ATOM = Atom.make<DateTime.Utc | null>(null).pipe(
  Atom.withLabel("web-thread-last-visited:empty"),
);
const EMPTY_THREAD_ERROR_ATOM = Atom.make<string | null>(null).pipe(
  Atom.withLabel("web-thread-error:empty"),
);
const EMPTY_UPDATED_AT_ATOM = Atom.make<DateTime.Utc | null>(null).pipe(
  Atom.withLabel("web-thread-updated-at:empty"),
);
const EMPTY_THREAD_HISTORY_ATOM = Atom.make<ThreadHistoryMeta>(EMPTY_THREAD_HISTORY_META).pipe(
  Atom.withLabel("web-thread-history:empty"),
);

export function useThreadRefs(enabled = true): ReadonlyArray<ThreadRef> {
  return useAtomValue(enabled ? threadShells.threadRefsAtom : EMPTY_THREAD_REFS_ATOM);
}

export function useProjects(): ReadonlyArray<Project> {
  return useAtomValue(projects.projectsAtom);
}

export function useThreadShells(enabled = true): ReadonlyArray<ThreadShell> {
  return useAtomValue(enabled ? threadShells.threadShellsAtom : EMPTY_THREAD_SHELLS_ATOM);
}

/** Whether any connected environment is hiding tagged threads right now. */
export function useServerHiding(): boolean {
  return useAtomValue(threadShells.serverHidingAtom);
}

/** Keys of threads the tag filter hides from display, by `threadKey`. */
export function useHiddenThreadKeys(): ReadonlySet<string> {
  return useAtomValue(threadShells.hiddenThreadKeysAtom);
}

/** Thread shells minus those the tag filter hides, for lists that show threads to the user. */
export function useVisibleThreadShells(enabled = true): ReadonlyArray<ThreadShell> {
  return useAtomValue(enabled ? threadShells.visibleThreadShellsAtom : EMPTY_THREAD_SHELLS_ATOM);
}

export function useServerShellBootstrapped(): boolean {
  return useAtomValue(serverShellBootstrappedAtom);
}

export function useServerProjectSnapshotReady(): boolean {
  return useAtomValue(serverProjectSnapshotReadyAtom);
}

/** Tasks linked environments run for a listed thread, by thread key; lists show them under it. */
export function useDelegatedUnderParent(): ReadonlySet<string> {
  return useAtomValue(threadShells.delegatedUnderParentAtom);
}

export function useThreadShellsForProjectRefs(
  refs: ReadonlyArray<ProjectRef>,
): ReadonlyArray<ThreadShell> {
  return useAtomValue(threadShells.threadShellsForProjectRefsAtom(refs));
}

export function useProject(ref: ProjectRef | null): Project | null {
  return useAtomValue(ref === null ? EMPTY_PROJECT_ATOM : projects.projectAtom(ref.projectId));
}

export function useThreadShell(ref: ThreadRef | null): ThreadShell | null {
  return useAtomValue(ref === null ? EMPTY_THREAD_SHELL_ATOM : threadShells.threadShellAtom(ref));
}

/** The shell without its streaming timestamps; see quietThreadShellAtom. */
export function useQuietThreadShell(ref: ThreadRef | null): ThreadShell | null {
  return useAtomValue(
    ref === null ? EMPTY_THREAD_SHELL_ATOM : threadShells.quietThreadShellAtom(ref),
  );
}

/** Every thread shell, held through streaming ticks; see quietThreadShellAtom. */
export function useQuietThreadShells(): ReadonlyArray<ThreadShell> {
  return useAtomValue(threadShells.quietThreadShellsAtom);
}

export function useChildThreadInputs(ref: ThreadRef | null) {
  return useAtomValue(
    ref === null ? EMPTY_THREAD_SHELLS_ATOM : threadShells.childThreadInputsAtom(ref),
  );
}

export function useThreadProjection(ref: ThreadRef | null): Thread | null {
  return useAtomValue(ref === null ? EMPTY_THREAD_PROJECTION_ATOM : threadDetails.threadAtom(ref));
}

/** The thread's structure, held through streamed assistant and reasoning text; see ThreadStructure. */
export function useQuietThreadProjection(ref: ThreadRef | null): ThreadStructureModel | null {
  return useAtomValue(
    ref === null ? EMPTY_THREAD_PROJECTION_ATOM : threadDetails.quietThreadAtom(ref),
  );
}

/** The detail's live visit mark, which the thread structure leaves out. */
export function useThreadLastVisitedAt(ref: ThreadRef | null): DateTime.Utc | null {
  return useAtomValue(
    ref === null ? EMPTY_LAST_VISITED_AT_ATOM : threadDetails.lastVisitedAtAtom(ref),
  );
}

/** The detail's live `updatedAt`, which the thread structure leaves out. */
export function useThreadUpdatedAt(ref: ThreadRef | null): DateTime.Utc | null {
  return useAtomValue(ref === null ? EMPTY_UPDATED_AT_ATOM : threadDetails.updatedAtAtom(ref));
}

export function useThreadStatus(ref: ThreadRef | null): ThreadStatus {
  return useAtomValue(ref === null ? EMPTY_THREAD_STATUS_ATOM : threadDetails.statusAtom(ref));
}

export function useThreadError(ref: ThreadRef | null): string | null {
  return useAtomValue(ref === null ? EMPTY_THREAD_ERROR_ATOM : threadDetails.errorAtom(ref));
}

export function useThreadHistory(ref: ThreadRef | null): ThreadHistoryMeta {
  return useAtomValue(ref === null ? EMPTY_THREAD_HISTORY_ATOM : threadDetails.historyAtom(ref));
}

export function resolveThreadDetailRef(
  ref: ThreadRef | null,
  options: {
    shellExists: boolean;
    waitForShell: boolean;
  },
): ThreadRef | null {
  return ref !== null && (!options.waitForShell || options.shellExists) ? ref : null;
}

export function useThreadVisibleTurnItems(
  ref: ThreadRef | null,
): ReadonlyArray<OrchestrationV2ProjectedTurnItem> {
  return useAtomValue(
    ref === null ? EMPTY_VISIBLE_TURN_ITEMS_ATOM : threadDetails.visibleTurnItemsAtom(ref),
  );
}

/** Visible turn items held through streamed assistant text; see useAssistantMessageText. */
export function useTimelineVisibleTurnItems(
  ref: ThreadRef | null,
): ReadonlyArray<OrchestrationV2ProjectedTurnItem> {
  return useAtomValue(
    ref === null ? EMPTY_VISIBLE_TURN_ITEMS_ATOM : threadDetails.timelineVisibleTurnItemsAtom(ref),
  );
}

/** One assistant message's live text, or null when the thread does not hold the item. */
export function useAssistantMessageText(
  ref: ThreadRef | null,
  itemId: string | undefined,
): string | null {
  return useAtomValue(
    ref === null || itemId === undefined
      ? EMPTY_ASSISTANT_MESSAGE_TEXT_ATOM
      : threadDetails.assistantMessageTextAtom(ref, itemId),
  );
}

/** Visible turn items without their streamed text; see ThreadStructure. */
export function useQuietThreadVisibleTurnItems(
  ref: ThreadRef | null,
): ReadonlyArray<ThreadStructureVisibleTurnItem> {
  return useAtomValue(
    ref === null ? EMPTY_VISIBLE_TURN_ITEMS_ATOM : threadDetails.quietVisibleTurnItemsAtom(ref),
  );
}

export function useThreadCheckpointSummaries(
  ref: ThreadRef | null,
): ReadonlyArray<ThreadCheckpointSummary> {
  return useAtomValue(
    ref === null ? EMPTY_CHECKPOINT_SUMMARIES_ATOM : threadDetails.checkpointSummariesAtom(ref),
  );
}

export function readProject(ref: ProjectRef): Project | null {
  return appAtomRegistry.get(projects.projectAtom(ref.projectId));
}

export function subscribeProject(
  ref: ProjectRef,
  listener: (project: Project | null) => void,
): () => void {
  return appAtomRegistry.subscribe(projects.projectAtom(ref.projectId), listener);
}

export function readProjects(): ReadonlyArray<Project> {
  return appAtomRegistry.get(projects.projectsAtom);
}

export function waitForProject(ref: ProjectRef, timeoutMs = 10_000): Promise<Project> {
  const current = readProject(ref);
  if (current !== null) return Promise.resolve(current);

  return new Promise((resolve, reject) => {
    let unsubscribe: (() => void) | null = null;
    const timeout = setTimeout(() => {
      unsubscribe?.();
      reject(new Error(m(msg("The project did not appear in the desktop app."))));
    }, timeoutMs);
    const finish = (project: Project | null) => {
      if (project === null) return;
      clearTimeout(timeout);
      unsubscribe?.();
      resolve(project);
    };
    unsubscribe = appAtomRegistry.subscribe(projects.projectAtom(ref.projectId), finish);
    finish(readProject(ref));
  });
}

/** Waits for removal from the live store; delete replies arrive before the shell stream. */
export function waitForProjectRemoval(ref: ProjectRef, timeoutMs = 5_000): Promise<boolean> {
  return waitForAtomValue({
    registry: appAtomRegistry,
    atom: projects.projectAtom(ref.projectId),
    predicate: (project) => project === null,
    timeoutMs,
  });
}

/** The thread's loaded timeline, for a handler that reads it once instead of subscribing. */
export function readThreadTurnItems(ref: ThreadRef) {
  return appAtomRegistry.get(threadDetails.quietThreadAtom(ref))?.projection.visibleTurnItems ?? [];
}

export function readThreadShell(ref: ThreadRef): ThreadShell | null {
  return appAtomRegistry.get(threadShells.threadShellAtom(ref));
}

export function waitForThreadShell(ref: ThreadRef, timeoutMs = 5_000): Promise<boolean> {
  return waitForAtomValue({
    registry: appAtomRegistry,
    atom: threadShells.threadShellAtom(ref),
    predicate: (thread) => thread !== null,
    timeoutMs,
  });
}

export function useServerSupportsServerBrowser(): boolean {
  return useServerConfig()?.environment.capabilities.serverBrowser === true;
}
export function readServerSupportsServerBrowser(): boolean {
  return readServerConfig()?.environment.capabilities.serverBrowser === true;
}
export function readServerConfigLoaded(): boolean {
  return appAtomRegistry.get(serverConfigAtom) !== null;
}
export function readServerSupportsAutoSettleOptOut(): boolean {
  return readServerConfig()?.environment.capabilities.threadAutoSettleOptOut === true;
}
export function readThreadRefs(): ReadonlyArray<ThreadRef> {
  return appAtomRegistry.get(threadShells.threadRefsAtom);
}

export function readThreadShells(): ReadonlyArray<ThreadShell> {
  return appAtomRegistry.get(threadShells.threadShellsAtom);
}

export function readDelegatedUnderParent(): ReadonlySet<string> {
  return appAtomRegistry.get(threadShells.delegatedUnderParentAtom);
}

function shellParentThreadId(
  thread: Pick<OrchestrationV2ThreadShell, "forkedFrom" | "lineage">,
): ThreadId | null {
  return thread.forkedFrom?.type === "run"
    ? thread.forkedFrom.threadId
    : thread.lineage.parentThreadId;
}

/** Retains unchanged reachable shells so unrelated streams do not re-render the panel. */
export function selectThreadRelationshipShells(
  threadId: ThreadId,
  projection: Pick<ThreadStructure, "thread" | "subagents" | "contextTransfers"> | null,
  threads: ReadonlyArray<OrchestrationV2ThreadShell>,
): ReadonlyArray<OrchestrationV2ThreadShell> {
  const named = new Set<string>([threadId]);
  if (projection !== null) {
    const parentThreadId = shellParentThreadId(projection.thread);
    if (parentThreadId !== null) named.add(parentThreadId);
    for (const subagent of projection.subagents) {
      if (subagent.childThreadId !== null) named.add(subagent.childThreadId);
      for (const agent of subagent.workflow?.agents ?? []) {
        if (agent.childThreadId !== undefined) named.add(agent.childThreadId);
      }
    }
    for (const transfer of projection.contextTransfers) {
      named.add(transfer.sourceThreadId);
      named.add(transfer.targetThreadId);
    }
  }
  const current = threads.find((thread) => thread.id === threadId);
  const currentParentId = current === undefined ? null : shellParentThreadId(current);
  if (currentParentId !== null) named.add(currentParentId);
  return threads.filter(
    (thread) => named.has(thread.id) || shellParentThreadId(thread) === threadId,
  );
}

const relationshipShellsAtomFamily = Atom.family((key: string) => {
  const ref = { threadId: key as ThreadId };
  let previous: ReadonlyArray<OrchestrationV2ThreadShell> = [];
  return Atom.make((get) => {
    const next = selectThreadRelationshipShells(
      ref.threadId,
      get(threadDetails.quietThreadAtom(ref))?.projection ?? null,
      get(threadShells.threadsAtom),
    ).map(
      (thread) =>
        get(
          threadShells.quietThreadShellAtom({
            threadId: thread.id,
          }),
        )?.source ?? thread,
    );
    if (arrayElementsEqual(previous, next)) return previous;
    previous = next;
    return next;
  }).pipe(Atom.withLabel(`web-thread-relationship-shells:${key}`));
});

export function useThreadRelationshipShells(
  ref: ThreadRef,
): ReadonlyArray<OrchestrationV2ThreadShell> {
  return useAtomValue(relationshipShellsAtomFamily(threadKey(ref)));
}

interface SubagentChild {
  readonly threadId: ThreadId;
  /** Set when the task ran on a linked environment, which holds its thread. */
  readonly title: string | null | undefined;
}

/**
 * The subagents a response reported on, read once on demand so a timeline row does not subscribe
 * to the thread for it. A result reaches the thread as a message from the subagent's thread or as
 * a completion notice, at the start of a run or steered into one, so the inputs just before the
 * response decide it. Turn items are read because older history loads nothing else.
 */
export function readResponseSubagents(
  ref: ThreadRef,
  itemId: TurnItemId,
): ReadonlyArray<Omit<SubagentChild, "title"> & { readonly title: string }> {
  const projection = appAtomRegistry.get(threadDetails.quietThreadAtom(ref))?.projection;
  if (!projection) return [];
  const items = projection.visibleTurnItems;
  const isInput = (index: number) => {
    const type = items[index]?.item.type;
    return type === "user_message" || type === "notification";
  };
  let index = items.findIndex((projected) => projected.sourceItemId === itemId) - 1;
  while (index >= 0 && !isInput(index)) index -= 1;

  const byTask = new Map<NodeId, SubagentChild>();
  const local = new Map<ThreadId, SubagentChild>();
  const remember = (taskId: NodeId, childThreadId: ThreadId | null, title: string | null) => {
    if (childThreadId !== null) {
      const child = { threadId: childThreadId, title };
      byTask.set(taskId, child);
      local.set(childThreadId, child);
    }
  };
  for (const { item } of items) {
    if (item.type === "subagent") {
      remember(item.subagentId, item.childThreadId, null);
    }
  }
  for (const subagent of projection.subagents) {
    remember(subagent.id, subagent.childThreadId, subagent.title);
  }

  const found = new Map<string, SubagentChild>();
  const add = (child: SubagentChild | undefined) => {
    if (child) found.set(child.threadId, child);
  };
  for (; index >= 0 && isInput(index); index -= 1) {
    const item = items[index]!.item;
    if (item.type === "notification") {
      // A notice names its child itself, so it counts even when the task is no longer loaded.
      if ("childThreadId" in item.source && item.source.childThreadId !== undefined) {
        const threadId = item.source.childThreadId;
        add(local.get(threadId) ?? { threadId, title: null });
      }
      for (const taskId of "taskIds" in item.source ? item.source.taskIds : []) {
        add(byTask.get(taskId));
      }
    } else if (item.type === "user_message") {
      const message = projection.messages.find(({ id }) => id === item.messageId);
      for (const taskId of message?.delegatedCompletion?.taskIds ?? []) add(byTask.get(taskId));
      // A sender counts only as this thread's subagent: a child's first message comes from its parent.
      if (item.senderThreadId !== undefined) add(local.get(item.senderThreadId));
    }
  }
  return [...found.values()].map(({ title, ...child }) => ({
    ...child,
    title:
      title?.trim() ||
      appAtomRegistry
        .get(
          threadShells.quietThreadShellAtom({
            threadId: child.threadId,
          }),
        )
        ?.title.trim() ||
      // oxlint-disable-next-line t3code/no-untranslated-copy -- subagent title stored in the reply record sent to the agent
      "Agent",
  }));
}
