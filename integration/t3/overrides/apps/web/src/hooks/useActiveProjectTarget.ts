import type { ThreadRef } from "@t3tools/contracts/single-server";
import { threadRef as makeThreadRef } from "@t3tools/client-runtime/single-server/references";
import { useProjects } from "~/state/entities";
import { useHandleNewThread } from "./useHandleNewThread";
export interface ActiveProjectTarget {
  readonly cwd: string;
  readonly projectName: string;
  readonly threadRef: ThreadRef;
}
export function useActiveProjectTarget(): ActiveProjectTarget | null {
  const { activeDraftThread, activeThread } = useHandleNewThread();
  const projects = useProjects();
  const thread = activeThread ?? activeDraftThread;
  const threadId = activeThread?.id ?? activeDraftThread?.threadId;
  const project = thread ? projects.find((candidate) => candidate.id === thread.projectId) : null;
  const cwd = thread?.worktreePath ?? project?.workspaceRoot;
  if (!thread || !threadId || !project || !cwd) return null;
  return {
    cwd,
    projectName: project.title,
    threadRef: makeThreadRef(threadId),
  };
}
