import { ProjectId, ThreadId } from "@t3tools/contracts/single-server";
import { describe, expect, it } from "vite-plus/test";
import { applicationChatTree, applicationChatRoots } from "./applicationChatTree";

const projectId = ProjectId.make("application-a");
function thread(name: string, parent?: string, sideChat = false) {
  const id = ThreadId.make(name);
  const parentThreadId = parent ? ThreadId.make(parent) : null;
  return {
    id,
    projectId,
    lineage: {
      parentThreadId,
      rootThreadId: parentThreadId ?? id,
      relationshipToParent: parent && !sideChat ? ("subagent" as const) : null,
      sideChat,
    },
    archivedAt: null,
    deletedAt: null,
  };
}
describe("application chat ownership", () => {
  it("groups nested workers under the chat that launched them even for old side chats", () => {
    const host = thread("host");
    const second = thread("second", "host", true);
    const child = thread("child", "second");
    const nested = thread("nested", "child");
    const tree = applicationChatTree([nested, host, child, second], projectId);
    expect(tree.children.get(second.id)).toEqual([nested.id, child.id]);
    expect(tree.children.has(host.id)).toBe(false);
    expect(tree.owner.get(nested.id)).toBe(second.id);
    expect(applicationChatRoots([nested.id, host.id, second.id, child.id], tree.owner)).toEqual([
      host.id,
      second.id,
    ]);
    expect(applicationChatRoots([child.id, nested.id], tree.owner)).toEqual([second.id]);
  });
  it("does not substitute the host for missing, foreign, archived, deleted or cyclic parents", () => {
    const all = [
      thread("host"),
      thread("foreign-worker", "foreign"),
      thread("cycle", "loop"),
      thread("loop", "cycle"),
      thread("missing-worker", "missing"),
      thread("archived-worker", "archived"),
      thread("deleted-worker", "deleted"),
      { ...thread("foreign"), projectId: ProjectId.make("application-b") },
      { ...thread("archived"), archivedAt: "2026-01-01" },
      { ...thread("deleted"), deletedAt: "2026-01-01" },
    ];
    const tree = applicationChatTree(all, projectId);
    expect(tree.byId.size).toBe(7);
    expect(tree.owner.size).toBe(0);
    expect(tree.children.size).toBe(0);
    const worker = ThreadId.make("missing-worker");
    expect(applicationChatRoots([worker], tree.owner)).toEqual([worker]);
  });
});
