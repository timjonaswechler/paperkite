import { projectRef, threadRef } from "@t3tools/client-runtime/single-server/references";
import { settlePromise } from "@t3tools/client-runtime/single-server/state/runtime";
import {
  AuthOrchestrationOperateScope,
  type ProjectIconOverride,
} from "@t3tools/contracts/single-server";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { InfoIcon, Trash2Icon } from "lucide-react";
import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import { useComposerDraftStore } from "../../composerDraftStore";
import { releaseProjectDraftUploads } from "../../lib/composerDraftUploads";
import { readLocalApi } from "../../localApi";
import { refreshProjectFaviconUrl } from "../../state/assets";
import { useThreadShells, waitForProjectRemoval } from "../../state/entities";
import { useServer } from "../../state/environments";

import { projectCommands } from "../../state/projects";
import { useServerScope } from "../../state/session";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { ProjectFavicon } from "../ProjectFavicon";
import { Alert, AlertDescription } from "../ui/alert";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";

import { ProjectActionsSettings } from "./ProjectActionsSettings";
import { ProjectDefaultsSettings } from "./ProjectDefaultsSettings";
import {
  canPickExternalProjectFavicon,
  ProjectFaviconPickerDialog,
} from "./ProjectFaviconPickerDialog";
import {
  defaultProjectIcon,
  hasDefaultProjectIcon,
  SCRATCH_PROJECT_TITLE,
} from "./ProjectSettingsPanel.logic";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import type { SettingsProject } from "./settingsScope";
import { useSettingsProjectGroups } from "./useSettingsProjectGroups";

const ProjectIconPickerDialog = lazy(() =>
  import("./ProjectIconPickerDialog").then((module) => ({
    default: module.ProjectIconPickerDialog,
  })),
);
export type ProjectSettingsCategory = "general" | "source-control" | "project";
export function ProjectSettingsPanel({
  projectKey,
  unavailable,
}: {
  projectKey: string;
  unavailable?: ReactNode;
}) {
  const gt = useGT();
  const project = useSettingsProjectGroups().find((candidate) => candidate.id === projectKey);
  return project ? (
    <ProjectDetail key={project.id} group={project} />
  ) : (
    (unavailable ?? (
      <p role="status" className="p-8 text-sm text-muted-foreground">
        {gt("This project is no longer available.")}
      </p>
    ))
  );
}
function ProjectDetail({ group }: { group: SettingsProject }) {
  const gt = useGT();
  const navigate = useNavigate({ from: "/settings" });
  const currentServer = useServer();
  const canEditGroup = useServerScope(AuthOrchestrationOperateScope);
  const threads = useThreadShells();
  const update = useOrchestrationCommand(projectCommands.update, { reportFailure: false });
  const remove = useOrchestrationCommand(projectCommands.delete, { reportFailure: false });
  const projectNameEditedRef = useRef(false);
  const faviconPath = group.faviconPath ?? null;
  const projectIcon = group.projectIcon ?? null;
  const canOrganize =
    canEditGroup &&
    currentServer.serverConfig?.environment.capabilities.projectOrganization === true;
  const [isOrganizing, setIsOrganizing] = useState(false);
  const updateAllMembers = async (
    input: Partial<{
      title: string;
      faviconPath: string | null;
      projectIcon: ProjectIconOverride | null;
      pinned: boolean;
      archived: boolean;
    }>,
    failureTitle: string,
  ) => {
    const result = await update({ projectId: group.id, ...input });
    if (result._tag === "Failure") toastManager.add({ type: "error", title: failureTitle });
    return result;
  };
  const organize = async (
    input: { pinned?: boolean; archived?: boolean },
    failureTitle: string,
  ) => {
    setIsOrganizing(true);
    await updateAllMembers(input, failureTitle);
    setIsOrganizing(false);
  };
  const renameGroup = async (next: string, edited: boolean) => {
    const title = next.trim();
    if (!title) {
      toastManager.add({ type: "warning", title: gt("Project title cannot be empty") });
      return;
    }
    if (edited && (title !== group.title || !group.hasCustomTitle))
      await updateAllMembers({ title }, gt("Failed to rename project"));
  };
  const [faviconPickerOpen, setFaviconPickerOpen] = useState(false);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [isSavingFavicon, setIsSavingFavicon] = useState(false);
  const setProjectIcon = async (input: {
    faviconPath: string | null;
    projectIcon: ProjectIconOverride | null;
  }) => {
    if (isSavingFavicon) return;
    setIsSavingFavicon(true);
    const result = await updateAllMembers(input, gt("Failed to update project icon"));
    if (result._tag === "Success")
      refreshProjectFaviconUrl({ cwd: group.workspaceRoot, faviconPath: input.faviconPath });
    setIsSavingFavicon(false);
  };
  const pickProjectFavicon =
    typeof window !== "undefined" &&
    canPickExternalProjectFavicon(group.workspaceRoot, navigator.platform)
      ? window.desktopBridge?.pickProjectFavicon
      : undefined;
  const canResetScratchTitle = group.isScratch && group.title !== SCRATCH_PROJECT_TITLE;
  const removeProject = async () => {
    const api = readLocalApi();
    if (!api || !canEditGroup) return;
    const confirmed = await settlePromise(() =>
      api.dialogs.confirm(
        gt('Remove "{title}" and its threads? Files on disk are not touched.', {
          title: group.title,
        }),
        { variant: "destructive" },
      ),
    );
    if (confirmed._tag !== "Success" || !confirmed.value) return;
    const result = await remove({ projectId: group.id, force: true });
    if (result._tag === "Failure") {
      toastManager.add({ type: "error", title: gt("Failed to remove project") });
      return;
    }
    const ref = projectRef(group.id);
    await waitForProjectRemoval(ref);
    releaseProjectDraftUploads(
      ref,
      threads
        .filter((thread) => thread.projectId === group.id)
        .map((thread) => threadRef(thread.id)),
    );
    const drafts = useComposerDraftStore.getState();
    const draft = drafts.getDraftThreadByProjectRef(ref);
    if (draft) drafts.clearDraftThread(draft.draftId);
    drafts.clearProjectDraftThreadId(ref);
    void navigate({ to: "/settings/projects", search: { project: undefined }, replace: true });
  };

  return (
    <>
      <SettingsPageContainer className="gap-6">
        <Alert variant="info">
          <InfoIcon aria-hidden />
          <AlertDescription>
            <T>
              Can't find a setting? Keep this project picked above and hop to any other settings
              page.
            </T>
          </AlertDescription>
        </Alert>
        <SettingsSection id="project-overview" title={gt("Project")} hideTitle>
          {!canEditGroup ? (
            <p className="px-3 py-2 text-sm text-muted-foreground sm:px-4">
              {gt("This connection cannot change this project.")}
            </p>
          ) : null}
          <SettingsRow
            title={gt("Name")}
            resetAction={
              canResetScratchTitle ? (
                <SettingResetButton
                  ariaLabel={gt("Reset project name to default")}
                  disabled={!canEditGroup}
                  onClick={() =>
                    void updateAllMembers(
                      { title: SCRATCH_PROJECT_TITLE },
                      gt("Failed to rename project"),
                    )
                  }
                />
              ) : null
            }
            control={
              <Input
                key={`${group.projectKey}:${group.displayName}`}
                size="sm"
                className="w-full sm:w-64"
                aria-label={gt("Project name")}
                disabled={!canEditGroup}
                defaultValue={group.displayName}
                onChange={() => {
                  projectNameEditedRef.current = true;
                }}
                onBlur={(event) => {
                  const wasEdited = projectNameEditedRef.current;
                  projectNameEditedRef.current = false;
                  void renameGroup(event.currentTarget.value, wasEdited);
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
              />
            }
          />
          <SettingsRow
            title={gt("Project icon")}
            description={
              projectIcon?.kind === "lucide"
                ? `${projectIcon.name} · ${projectIcon.color}`
                : projectIcon?.kind === "monogram"
                  ? `${projectIcon.text} · ${projectIcon.color}`
                  : projectIcon?.kind === "emoji"
                    ? projectIcon.emoji
                    : (faviconPath ?? gt("Automatic"))
            }
            resetAction={
              !hasDefaultProjectIcon(group) ? (
                <SettingResetButton
                  ariaLabel={gt("Reset project icon to default")}
                  disabled={isSavingFavicon || !canEditGroup}
                  onClick={() => void setProjectIcon(defaultProjectIcon(group))}
                />
              ) : null
            }
            control={
              <div className="flex items-center gap-2">
                <ProjectFavicon project={group} className="size-6" />
                <Button
                  size="sm"
                  variant="outline"
                  type="button"
                  aria-label={gt("Choose a project icon")}
                  disabled={isSavingFavicon || !canEditGroup}
                  onClick={() => setIconPickerOpen(true)}
                >
                  <T>Choose icon</T>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  type="button"
                  aria-label={gt("Choose a project icon file")}
                  disabled={isSavingFavicon || !canEditGroup}
                  onClick={() => setFaviconPickerOpen(true)}
                >
                  <T>Choose file</T>
                </Button>
              </div>
            }
          />
          {canOrganize ? (
            <>
              <SettingsRow
                title={gt("Pin")}
                description={gt("Pinned projects come first in project pickers.")}
                control={
                  <Switch
                    checked={group.pinnedAt != null}
                    disabled={isOrganizing}
                    onCheckedChange={(checked) =>
                      void organize(
                        { pinned: Boolean(checked) },
                        checked ? gt("Failed to pin project") : gt("Failed to unpin project"),
                      )
                    }
                    aria-label={gt("Pin project")}
                  />
                }
              />
              <SettingsRow
                title={gt("Archive")}
                description={
                  group.archivedAt != null
                    ? gt("Hidden from project pickers. Threads and files are kept.")
                    : gt("Hides the project from project pickers. Threads and files are kept.")
                }
                control={
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isOrganizing}
                    onClick={() =>
                      void organize(
                        { archived: !(group.archivedAt != null) },
                        group.archivedAt != null
                          ? gt("Failed to unarchive project")
                          : gt("Failed to archive project"),
                      )
                    }
                  >
                    {group.archivedAt != null
                      ? gt("Unarchive")
                      : gt("Archive", { $context: "verb, archives a project" })}
                  </Button>
                }
              />
            </>
          ) : null}
        </SettingsSection>
        <ProjectDefaultsSettings category="project" />
        <ProjectActionsSettings />
        <SettingsSection title={gt("Folders")}>
          <SettingsRow title={gt("Folder")} description={group.workspaceRoot} />
        </SettingsSection>
        <SettingsSection title={gt("Danger")}>
          <SettingsRow
            title={gt("Remove project")}
            description={gt(
              "Deletes the project entry and its threads. Files on disk are not touched.",
            )}
            control={
              <Button
                size="sm"
                variant="destructive-outline"
                disabled={!canEditGroup}
                onClick={() => void removeProject()}
              >
                <Trash2Icon />
                {gt("Remove project")}
              </Button>
            }
          />
        </SettingsSection>
      </SettingsPageContainer>

      <ProjectFaviconPickerDialog
        key={`${group.workspaceRoot}:${faviconPickerOpen}`}
        cwd={group.workspaceRoot}
        onOpenChange={setFaviconPickerOpen}
        {...(pickProjectFavicon
          ? { onPickExternal: () => pickProjectFavicon(group.workspaceRoot) }
          : {})}
        onSelect={(path) => void setProjectIcon({ faviconPath: path, projectIcon: null })}
        open={faviconPickerOpen && canEditGroup}
        projectName={group.displayName}
      />
      {iconPickerOpen && canEditGroup ? (
        <Suspense fallback={null}>
          <ProjectIconPickerDialog
            current={projectIcon}
            projectName={group.title}
            open
            onOpenChange={setIconPickerOpen}
            onSelect={(icon) => void setProjectIcon({ faviconPath: null, projectIcon: icon })}
          />
        </Suspense>
      ) : null}
    </>
  );
}
