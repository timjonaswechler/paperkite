import type { ThreadId } from "@t3tools/contracts/single-server";
import type { ThreadShell } from "@t3tools/client-runtime/single-server/state/models";

type ChatLink = Pick<ThreadShell, "id" | "lineage" | "projectId" | "archivedAt" | "deletedAt">;

// Independent chats (including older side chats) own their own workers. Nested workers
// belong to the first actual chat in their ancestry, never to the panel's host by default.
function applicationChatOwner<T extends ChatLink>(thread: T, byId: ReadonlyMap<ThreadId, T>) {
  let current = thread;
  const seen = new Set<ThreadId>();
  while (current.lineage.relationshipToParent === "subagent") {
    const parentId = current.lineage.parentThreadId;
    if (!parentId || seen.has(parentId)) return null;
    seen.add(parentId);
    const parent = byId.get(parentId);
    if (!parent || parent.projectId !== thread.projectId || parent.archivedAt || parent.deletedAt) {
      return null;
    }
    current = parent;
  }
  return current;
}

export function applicationChatTree<T extends ChatLink>(
  threads: readonly T[],
  projectId: T["projectId"],
) {
  const byId = new Map<ThreadId, T>();
  const parents = new Set<ThreadId>();
  for (const thread of threads) {
    if (thread.projectId !== projectId || thread.archivedAt || thread.deletedAt) continue;
    byId.set(thread.id, thread);
    if (thread.lineage.parentThreadId) parents.add(thread.lineage.parentThreadId);
  }
  const owner = new Map<ThreadId, ThreadId>();
  const children = new Map<ThreadId, ThreadId[]>();
  for (const thread of byId.values()) {
    if (thread.lineage.relationshipToParent !== "subagent") continue;
    const chat = applicationChatOwner(thread, byId);
    if (!chat) continue;
    owner.set(thread.id, chat.id);
    const group = children.get(chat.id) ?? [];
    group.push(thread.id);
    children.set(chat.id, group);
  }
  return { byId, children, owner, parents };
}

// An open subagent keeps its owning chat reachable even after the chat tab closes.
// The order of actual chat tabs wins over that of their workers.
export function applicationChatRoots(
  tabIds: readonly ThreadId[],
  owner: ReadonlyMap<ThreadId, ThreadId>,
) {
  const roots = new Set(tabIds.filter((id) => !owner.has(id)));
  for (const id of tabIds) roots.add(owner.get(id) ?? id);
  return [...roots];
}
