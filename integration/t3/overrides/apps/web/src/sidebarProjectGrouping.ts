import type { ProjectRef } from "@t3tools/contracts/single-server";
import { projectRef } from "@t3tools/client-runtime/single-server/references";
import { msg } from "gt-react";

import { m, type MessageResolver } from "./i18n/messages";
import type { Project } from "./types";

// Folder projects are independent resources, even when their paths or former repositories match.
export interface SidebarProjectGroupMember extends Project {
  physicalProjectKey: string;
}
export interface SidebarProjectSnapshot extends Project {
  projectKey: string;
  displayName: string;
  groupedProjectCount: number;
  memberProjects: readonly SidebarProjectGroupMember[];
  memberProjectRefs: readonly ProjectRef[];
  pinned: boolean;
  archived: boolean;
}
export interface SidebarProjectPickerEntry {
  group: SidebarProjectSnapshot;
  targetProject: SidebarProjectGroupMember;
  isPreferred: boolean;
}

export function buildSidebarProjectSnapshots(
  input: {
    projects: readonly Project[];
    groupScratchProjects?: boolean;
  },
  resolve: MessageResolver = m,
): SidebarProjectSnapshot[] {
  const groups: SidebarProjectGroupMember[][] = [];
  let scratch: SidebarProjectGroupMember[] | undefined;
  for (const project of input.projects) {
    const member = { ...project, physicalProjectKey: project.id };
    if (input.groupScratchProjects && project.isScratch) {
      if (!scratch) {
        scratch = [];
        groups.push(scratch);
      }
      scratch.push(member);
    } else groups.push([member]);
  }
  return groups.map((members) => {
    const representative = members.find((project) => project.archivedAt == null) ?? members[0]!;
    return {
      ...representative,
      projectKey: representative.id,
      displayName:
        representative.isScratch && input.groupScratchProjects
          ? resolve(msg("No project"))
          : representative.title,
      groupedProjectCount: members.length,
      memberProjects: members,
      memberProjectRefs: members.map((member) => projectRef(member.id)),
      pinned: members.some((project) => project.pinnedAt != null),
      archived: members.every((project) => project.archivedAt != null),
    };
  });
}

export function getSidebarProjectSettingsKey(
  group: SidebarProjectSnapshot,
  ref?: ProjectRef,
): string {
  return group.memberProjects.find((project) => project.id === ref?.projectId)?.id ?? group.id;
}

export function resolveSidebarProjectScopeKey(input: {
  groups: readonly SidebarProjectSnapshot[];
  key: string | null;
  canClearMissingScope?: boolean;
}): string | null {
  if (input.key === null) return null;
  const group = input.groups.find(
    (candidate) =>
      candidate.projectKey === input.key ||
      candidate.memberProjects.some((member) => member.id === input.key),
  );
  return group?.projectKey ?? (input.canClearMissingScope ? null : input.key);
}

export function resolveSidebarProjectScopeKeys(input: {
  groups: readonly SidebarProjectSnapshot[];
  keys: readonly string[];
  canClearMissingScope?: boolean;
}): string[] {
  return [
    ...new Set(input.keys.flatMap((key) => resolveSidebarProjectScopeKey({ ...input, key }) ?? [])),
  ];
}

export function buildSidebarProjectPickerEntries(input: {
  groups: readonly SidebarProjectSnapshot[];
  preferredProjectRef: ProjectRef | null;
}): SidebarProjectPickerEntry[] {
  const entries = input.groups.flatMap((group) => {
    const members = group.memberProjects.filter((project) => project.archivedAt == null);
    const preferred = members.find((member) => member.id === input.preferredProjectRef?.projectId);
    const targetProject =
      preferred ?? members.find((member) => member.id === group.id) ?? members[0];
    return targetProject ? [{ group, targetProject, isPreferred: preferred !== undefined }] : [];
  });
  return [
    ...entries.filter((entry) => entry.isPreferred),
    ...entries.filter((entry) => !entry.isPreferred),
  ];
}
