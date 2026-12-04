import type { Project } from "../../types";
import { resolveSettingsScope, type SettingsProject } from "./settingsScope";
export function singleServerSettingsGroups(projects: readonly Project[]): SettingsProject[] {
  return projects
    .map((project) => ({
      ...project,
      projectKey: String(project.id),
      displayName: project.title,
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}
export const resolveSingleServerSettingsScope = resolveSettingsScope;
export { planScopedSettingsPatch as planSingleServerSettingsPatch } from "./scopedSettings";
