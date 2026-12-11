export * from "../../core/projectPaths.ts";
import type { OrchestrationV2ShellSnapshot } from "@t3tools/contracts/single-server";
import type { ProjectId } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import type { ShellState } from "./shell.ts";
import { presentProject, type Project } from "./models.ts";
import { arrayElementsEqual } from "../../core/array.ts";
export function createProjectAtoms(input: {
  readonly shellStateValueAtom: Atom.Atom<ShellState>;
  readonly snapshotAtom?: Atom.Atom<OrchestrationV2ShellSnapshot | null>;
}) {
  const cache = new WeakMap<OrchestrationV2ShellSnapshot["projects"][number], Project>();
  let previous: ReadonlyArray<Project> = [];
  const projectsAtom = Atom.make((get) => {
    const snapshot =
      input.snapshotAtom === undefined
        ? Option.getOrNull(get(input.shellStateValueAtom).snapshot)
        : get(input.snapshotAtom);
    const projects =
      snapshot?.projects.map((source) => {
        let project = cache.get(source);
        if (project === undefined) {
          project = presentProject(source);
          cache.set(source, project);
        }
        return project;
      }) ?? [];
    if (arrayElementsEqual(previous, projects)) return previous;
    previous = projects;
    return projects;
  });
  const projectAtom = Atom.family((projectId: ProjectId) =>
    Atom.make((get) => get(projectsAtom).find((project) => project.id === projectId) ?? null),
  );
  return { projectsAtom, projectAtom };
}
