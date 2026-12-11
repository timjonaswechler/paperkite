import type { SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import type { Project } from "../types";
import { T } from "gt-react";

import {
  buildCommandPaletteProjectMetadata,
  buildProjectActionItems,
  ITEM_ICON_CLASS,
  type CommandPaletteItemPin,
  type CommandPaletteProject,
} from "./CommandPalette.logic";
import { ProjectFavicon } from "./ProjectFavicon";
import { CommandPaletteMetaDot } from "./ThreadCommandSubtitle";
interface ProjectItemsInput {
  readonly projects: ReadonlyArray<CommandPaletteProject>;
  readonly projectGroupByTargetKey: ReadonlyMap<string, SidebarProjectSnapshot>;
  readonly runProject: (project: CommandPaletteProject) => Promise<void>;
  readonly pin?: (project: CommandPaletteProject) => CommandPaletteItemPin | null;
}
function projectFaviconIcon(project: Project) {
  return <ProjectFavicon project={project} className={ITEM_ICON_CLASS} />;
}
export function buildProjectSearchItems(input: ProjectItemsInput) {
  return buildProjectActionItems({
    projects: input.projects,
    valuePrefix: "project",
    searchTerms: (project) =>
      buildCommandPaletteProjectMetadata({
        projects: input.projectGroupByTargetKey.get(project.id)?.memberProjects ?? [project],
      }).searchTerms,
    renderDescription: (project) => (
      <ProjectLocationDescription workspaceRoot={project.workspaceRoot} />
    ),
    icon: projectFaviconIcon,
    runProject: input.runProject,
    ...(input.pin
      ? {
          pin: input.pin,
        }
      : {}),
  });
}
export function buildNewThreadInProjectItems(
  input: ProjectItemsInput & {
    readonly currentProjectKey: string | null;
  },
) {
  return buildProjectActionItems({
    projects: input.projects,
    valuePrefix: "new-thread-in",
    searchTerms: (project) =>
      input.projectGroupByTargetKey
        .get(project.id)
        ?.memberProjects.flatMap((member) => [member.title, member.workspaceRoot]) ?? [],
    renderDescription: (project) => (
      <ProjectLocationDescription
        workspaceRoot={project.workspaceRoot}
        current={input.currentProjectKey === project.id}
      />
    ),
    icon: projectFaviconIcon,
    runProject: input.runProject,
    ...(input.pin
      ? {
          pin: input.pin,
        }
      : {}),
  });
}
function ProjectLocationDescription(props: {
  readonly workspaceRoot: string;
  readonly current?: boolean;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1">
      {props.current ? (
        <>
          <span className="shrink-0">
            <T context="this project is the current one">Current</T>
          </span>
          <CommandPaletteMetaDot />
        </>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{props.workspaceRoot}</span>
    </span>
  );
}
