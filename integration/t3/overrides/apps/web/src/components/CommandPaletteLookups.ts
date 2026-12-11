import { type ClientSettings } from "@t3tools/contracts/single-server";
import { useClientSettings } from "../hooks/useSettings";
import { useProjects, useVisibleThreadShells } from "../state/entities";
import { buildSidebarProjectSnapshots } from "../sidebarProjectGrouping";
import { useUiStateStore } from "../uiStateStore";
import { orderItemsByPreferredIds, sortLogicalProjectsForSidebar } from "./Sidebar.logic";
export function useProjectLookups() {
  const projects = useProjects();
  return {
    projectByKey: new Map(projects.map((project) => [project.id, project])),
  };
}
export const selectCommandPaletteClientSettings = (settings: ClientSettings) => ({
  sidebarProjectSortOrder: settings.sidebarProjectSortOrder,
  sidebarThreadSortOrder: settings.sidebarThreadSortOrder,
});
export function useSortedProjectGroups() {
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const projectOrder = useUiStateStore((store) => store.projectOrder);
  const clientSettings = useClientSettings(selectCommandPaletteClientSettings);
  const orderedProjects = orderItemsByPreferredIds({
    items: projects,
    preferredIds: projectOrder,
    getId: (project) => project.id,
  });
  const groups = buildSidebarProjectSnapshots({
    projects: clientSettings.sidebarProjectSortOrder === "manual" ? orderedProjects : projects,
  });
  return sortLogicalProjectsForSidebar(groups, threads, clientSettings.sidebarProjectSortOrder);
}
