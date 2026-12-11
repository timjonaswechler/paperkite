import type { Project } from "@t3tools/client-runtime/single-server/state/models";
import {
  createProjectAtoms,
  isScratchProject,
} from "@t3tools/client-runtime/single-server/state/projects";
import { createRpcQueryAtomFamily } from "@t3tools/client-runtime/single-server/state/runtime";
import type { ProjectId } from "@t3tools/contracts";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { WS_METHODS } from "@t3tools/contracts/single-server";
import { Atom } from "effect/reactivity";
import { serverConnection } from "../connection/catalog";
import { connectionAtomRuntime } from "../connection/runtime";
import { arrayElementsEqual } from "./collections";
import { createProjectCommands } from "./projectCommands";
import { serverConfigAtom } from "./server";
import { readServerScope } from "./session";
import { serverShell } from "./shell";

export function canCreateProject(): boolean {
  return readServerScope(AuthOrchestrationOperateScope);
}
const coreProjects = createProjectAtoms({ shellStateValueAtom: serverShell.stateValueAtom });
const scratchRootAtom = Atom.make((get) => get(serverConfigAtom)?.scratchWorkspaceRoot ?? null);
const scratchValues = new WeakMap<Project, Project>();
const projectAtom = Atom.family((id: ProjectId) =>
  Atom.make((get) => {
    const project = get(coreProjects.projectAtom(id));
    if (project === null || !isScratchProject(project, get(scratchRootAtom))) return project;
    let marked = scratchValues.get(project);
    if (marked === undefined) {
      marked = { ...project, isScratch: true };
      scratchValues.set(project, marked);
    }
    return marked;
  }),
);
const projectsAtom = Atom.make((get) => {
  const next = get(coreProjects.projectsAtom).flatMap((project) => {
    const value = get(projectAtom(project.id));
    return value === null ? [] : [value];
  });
  const previous = get.self<ReadonlyArray<Project>>();
  return previous._tag === "Some" && arrayElementsEqual(previous.value, next)
    ? previous.value
    : next;
});
export const projects = { projectAtom, projectsAtom };
export const projectCommands = createProjectCommands(connectionAtomRuntime, {
  projectAtom: (ref) => projects.projectAtom(ref.projectId),
});
export const projectContentSearch = createRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "projects:search-contents",
  tag: WS_METHODS.projectsSearchContents,
  staleTimeMs: 5000,
  idleTtlMs: 60000,
});
export const defaultProjectFallbackReadyAtom = Atom.family((projectKey: string | null) =>
  Atom.make((get) => {
    if (projectKey === null) return true;
    if (get(serverShell.statusAtom) === "live") return true;
    const connection = get(serverConnection.stateValueAtom);
    return (
      connection.phase === "offline" ||
      connection.phase === "blocked" ||
      (connection.phase === "retrying" && connection.attempt > 2)
    );
  }),
);
