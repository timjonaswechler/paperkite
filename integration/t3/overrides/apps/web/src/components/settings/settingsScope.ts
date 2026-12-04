import { msg } from "gt-react";
import { m, type MessageResolver } from "../../i18n/messages";
import type { Project } from "../../types";

export type SettingsProject = Project & {
  readonly projectKey: string;
  readonly displayName: string;
};
export interface SettingsScopeSearch {
  project?: string | undefined;
  unsupportedScope?: true | undefined;
}
export type ResolvedSettingsScope =
  | { kind: "server"; label: string }
  | { kind: "project"; label: string; project: SettingsProject }
  | { kind: "unavailable"; label: string; message: string };

export function validateSettingsScopeSearch(raw: Record<string, unknown>): SettingsScopeSearch {
  const project = typeof raw.project === "string" && raw.project.trim() ? raw.project : undefined;
  const unsupportedScope =
    raw.unsupportedScope !== undefined ||
    ["machine", "checkout", "environmentId"].some((key) => raw[key] !== undefined);
  return {
    ...(project === undefined ? {} : { project }),
    ...(unsupportedScope ? { unsupportedScope: true } : {}),
  };
}

export function resolveSettingsScope(
  search: SettingsScopeSearch,
  projects: readonly SettingsProject[],
  resolve: MessageResolver = m,
): ResolvedSettingsScope {
  if (search.unsupportedScope)
    return {
      kind: "unavailable",
      label: resolve(msg("Unavailable selection")),
      message: resolve(msg("Could not open the link")),
    };
  if (search.project !== undefined) {
    const project = projects.find((candidate) => candidate.id === search.project);
    return project
      ? { kind: "project", project, label: project.displayName }
      : {
          kind: "unavailable",
          label: resolve(msg("Unavailable selection")),
          message: resolve(msg("This project is no longer available.")),
        };
  }
  return { kind: "server", label: resolve(msg("Defaults")) };
}
