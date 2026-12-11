import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  AuthOrchestrationOperateScope,
  type ProjectIconOverride,
} from "@t3tools/contracts/single-server";
import {
  isAtomCommandInterrupted,
  mapAtomCommandResult,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { AsyncResult } from "effect/reactivity";
import * as Cause from "effect/Cause";
import { msg } from "gt-react";
import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { m } from "../i18n/messages";
import type { SidebarProjectGroupMember } from "../sidebarProjectGrouping";
import { useServerConfig } from "../state/server";
import { readServer } from "../state/environments";
import { projectCommands } from "../state/projects";
import { readServerScope, useServerScope } from "../state/session";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
export type ProjectGroupUpdate = Partial<{
  title: string;
  faviconPath: string | null;
  projectIcon: ProjectIconOverride | null;
  pinned: boolean;
  archived: boolean;
}>;
type ProjectGroupMember = Pick<SidebarProjectGroupMember, "id">;
function useProjectGroupUpdate() {
  const config = useServerConfig();
  const updateProject = useOrchestrationCommand(projectCommands.update, {
    reportFailure: false,
  });
  const updateProjectGroup = async <TMember extends ProjectGroupMember>(
    members: ReadonlyArray<TMember>,
    input: ProjectGroupUpdate | ((member: TMember) => ProjectGroupUpdate),
    failureTitle: string,
  ): Promise<AtomCommandResult<void, unknown>> => {
    const denied = checkProjectAccess(members, failureTitle);
    if (denied) return denied;
    if (readServer().connection.phase !== "connected")
      return failWith(failureTitle, m(msg("Connect the server and try again.")));
    for (const member of members) {
      const revoked = checkProjectAccess([member], failureTitle);
      if (revoked) return revoked;
      const result = mapAtomCommandResult(
        await updateProject({
          projectId: member.id,
          ...(typeof input === "function" ? input(member) : input),
        }),
        () => undefined,
      );
      if (result._tag === "Failure") {
        reportProjectFailure(failureTitle, result);
        return result;
      }
    }
    return AsyncResult.success(undefined);
  };
  const canOrganizeProjectGroup = (members: ReadonlyArray<ProjectGroupMember>) =>
    members.length > 0 && config?.environment.capabilities.projectOrganization === true;
  return {
    updateProjectGroup,
    canOrganizeProjectGroup,
  };
}
export function useProjectPin() {
  const { updateProjectGroup, canOrganizeProjectGroup } = useProjectGroupUpdate();
  const canOperate = useServerScope(AuthOrchestrationOperateScope);
  type PinnableGroup = {
    readonly memberProjects: ReadonlyArray<ProjectGroupMember>;
    readonly pinned: boolean;
  };
  const canPinProjectGroup = (group: PinnableGroup) =>
    canOperate && canOrganizeProjectGroup(group.memberProjects);
  const setProjectGroupPinned = (group: PinnableGroup, pinned: boolean) => {
    void updateProjectGroup(
      group.memberProjects,
      {
        pinned,
      },
      pinned ? m(msg("Failed to pin project")) : m(msg("Failed to unpin project")),
    );
  };
  return {
    canPinProjectGroup,
    setProjectGroupPinned,
    toggleProjectGroupPin: (group: PinnableGroup) => setProjectGroupPinned(group, !group.pinned),
  };
}
function checkProjectAccess(
  members: ReadonlyArray<ProjectGroupMember>,
  failureTitle: string,
): AtomCommandResult<void, unknown> | null {
  return members.length > 0 && !readServerScope(AuthOrchestrationOperateScope)
    ? failWith(failureTitle, m(msg("This connection cannot change projects.")))
    : null;
}
export function reportProjectFailure(title: string, result: AtomCommandResult<unknown, unknown>) {
  if (result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title,
      description:
        thrownErrorMessage(squashAtomCommandFailure(result), m) ?? m(msg("An error occurred.")),
    }),
  );
}
function failWith(title: string, message: string): AtomCommandResult<void, unknown> {
  const result = AsyncResult.failure<void, Error>(Cause.fail(new Error(message)));
  reportProjectFailure(title, result);
  return result;
}
