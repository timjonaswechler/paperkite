import { requestConfirmDialog } from "~/confirmDialog";
import type { DesktopUpdateChannel } from "@t3tools/contracts";
import type { ServerInstallation } from "@t3tools/contracts/single-server";
import type { ServerSelfUpdateCapability } from "@t3tools/contracts/single-server";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useAtomValue } from "@effect/atom-react";
import { managedUpdatesDenial } from "@t3tools/client-runtime/contract-labels";
import { serverSession } from "~/state/session";
import {
  serverUpdateFailureText,
  type ServerUpdateStage,
  type ServerUpdateState,
} from "../state/serverUpdates";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { CircleArrowUpIcon } from "lucide-react";
import { type ComponentProps } from "react";
import { msg, T, useGT, useMessages } from "gt-react";
import { m, type MessageResolver } from "../i18n/messages";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { server } from "~/state/server";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useAtomCommand } from "~/state/use-atom-command";
import { useServerConfig, serverConfigAtom } from "~/state/server";
import { usePrimaryManagedPolicy as useManagedPolicy } from "~/state/managedPolicy";
import { ManagedControl } from "./ManagedPolicy";
import { manualServerUpdateCommand } from "~/versionSkew";
import { crossesReleaseTrack } from "@t3tools/shared/cliRelease";
import { Button } from "./ui/button";
import { toastManager } from "./ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";
const UPDATE_STAGE_LABELS: Record<ServerUpdateStage, string> = {
  downloading: msg("Downloading…"),
  installing: msg("Downloading…"),
  resuming: msg("Restarting…"),
};
let updatePending = false;
export function serverUpdateStageLabel(
  stage: ServerUpdateStage,
  resolve: MessageResolver = m,
): string {
  return resolve(UPDATE_STAGE_LABELS[stage]);
}

/** Why the environment's policy refuses server updates, read outside render. */
function readUpdatesDenial(): string | undefined {
  return managedUpdatesDenial(appAtomRegistry.get(serverConfigAtom)?.managedPolicy, m);
}

/** Hosts refuse a Stable/Nightly crossing outside a track switch, which checks the database first. */
function refusedCrossing(
  target: {
    readonly selfUpdate: ServerSelfUpdateCapability | null;
    readonly targetVersion: string;
    readonly channel?: DesktopUpdateChannel | undefined;
  },
  serverVersion: string | undefined,
): boolean {
  return (
    target.channel === undefined &&
    target.selfUpdate !== null &&
    serverVersion !== undefined &&
    crossesReleaseTrack(serverVersion, target.targetVersion)
  );
}
function CrossTrackNote() {
  return (
    <span className="text-muted-foreground text-xs">
      <T>Switch tracks in About → Update track</T>
    </span>
  );
}
function updateFailureMessage(error: unknown): string {
  return thrownErrorMessage(error, m) ?? m(msg("Server update failed."));
}
export interface ServerUpdateTarget {
  readonly serverLabel: string;
  readonly selfUpdate: ServerSelfUpdateCapability | null;
  readonly installation?: ServerInstallation | undefined;
  readonly desktopAppUpdate?: boolean;
  readonly targetVersion: string;
  /** Set only by a track switch; the host's desktop app moves to this track. */
  readonly channel?: DesktopUpdateChannel;
  /** A track switch's checked release migration; the host re-checks its own database. */
  readonly targetDatabaseMigration?: number;
  /** The host already runs its track's newest build and only saves the track. */
  readonly trackOnly?: boolean;
}
type UpdateButtonProps = Pick<ComponentProps<typeof Button>, "variant" | "size" | "className"> & {
  readonly label?: string;
  readonly appearance?: "button" | "icon";
};
export type ServerUpdateOutcome =
  | {
      readonly status: "updated" | "skipped";
    }
  | {
      readonly status: "failed";
      readonly message: string;
    };

/** Toasts its success or failure unless `quiet`; never rejects. */
export function useServerUpdate() {
  const updateServer = useAtomCommand(server.updateServer, {
    reportFailure: false,
  });
  return async (
    target: ServerUpdateTarget,
    {
      quiet = false,
    }: {
      readonly quiet?: boolean;
    } = {},
  ): Promise<ServerUpdateOutcome> => {
    const { serverLabel, selfUpdate, targetVersion } = target;
    const denial = readUpdatesDenial();
    if (denial !== undefined) {
      if (!quiet) {
        toastManager.add({
          type: "error",
          title: m(
            msg("{serverLabel} not updated", {
              serverLabel,
            }),
          ),
          description: denial,
        });
      }
      return {
        status: "failed",
        message: denial,
      };
    }
    if (!canUpdateServer(appAtomRegistry.get(serverSession.accessStateAtom)) || updatePending)
      return {
        status: "skipped",
      };
    if (selfUpdate === "desktop-managed") {
      const confirmed =
        (await requestConfirmDialog(
          m(
            msg(
              "Update the T3 Code desktop app that runs {serverLabel}? It will close and relaunch.",
              { serverLabel },
            ),
          ),
          { initialFocus: "confirm" },
        )) ?? true;
      if (
        !confirmed ||
        !canUpdateServer(appAtomRegistry.get(serverSession.accessStateAtom)) ||
        updatePending
      )
        return { status: "skipped" };
    }
    updatePending = true;
    const result = await updateServer({
      targetVersion,
      ...(target.channel === undefined
        ? {}
        : {
            channel: target.channel,
          }),
      ...(target.targetDatabaseMigration === undefined
        ? {}
        : {
            targetDatabaseMigration: target.targetDatabaseMigration,
          }),
    });
    updatePending = false;
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result))
        return {
          status: "skipped",
        };
      const message = updateFailureMessage(squashAtomCommandFailure(result));
      if (!quiet) {
        toastManager.add({
          type: "error",
          title: m(
            msg("{serverLabel} update failed", {
              serverLabel,
            }),
          ),
          description: message,
        });
      }
      return {
        status: "failed",
        message,
      };
    }
    if (!quiet) {
      toastManager.add({
        type: "success",
        title: m(
          msg("{serverLabel} updated", {
            serverLabel,
          }),
        ),
        description:
          selfUpdate === "desktop-managed"
            ? m(
                msg("Desktop app relaunched on {version}.", {
                  version: result.value.targetVersion,
                }),
              )
            : m(
                msg("Reconnected on t3@{version}.", {
                  version: result.value.targetVersion,
                }),
              ),
      });
    }
    return {
      status: "updated",
    };
  };
}
function canUpdateServer(access: { readonly connected: boolean }): boolean {
  return access.connected;
}
export function ServerUpdateProgress({
  state,
}: {
  readonly state: Exclude<
    ServerUpdateState,
    {
      status: "idle";
    }
  >;
}) {
  const messages = useMessages();
  if (state.status === "failed") {
    return (
      <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-destructive" role="alert">
        <span className="size-1.5 shrink-0 rounded-full bg-destructive" aria-hidden="true" />
        <Tooltip>
          <TooltipTrigger
            render={
              <span className="min-w-0 truncate">{serverUpdateFailureText(state, messages)}</span>
            }
          />
          <TooltipPopup side="top">{serverUpdateFailureText(state, messages)}</TooltipPopup>
        </Tooltip>
      </div>
    );
  }
  return (
    <div className="mt-1 flex items-center gap-2 text-xs font-medium text-foreground">
      <span className="size-1.5 shrink-0 rounded-full bg-foreground" aria-hidden="true" />
      <span>{serverUpdateStageLabel(state.stage, messages)}</span>
    </div>
  );
}

/** client-runtime owns self-updates so unmounting during reconnect preserves operation state. */
export function ServerUpdateAction({
  serverLabel,
  selfUpdate,
  installation,
  desktopAppUpdate = false,
  targetVersion,
  channel,
  label,
  variant = "outline",
  size = "xs",
  className,
  appearance = "button",
}: ServerUpdateTarget & UpdateButtonProps) {
  const gt = useGT();
  const messages = useMessages();
  const serverVersion = useServerConfig()?.environment.serverVersion;
  const sessionStateAtom = serverSession.accessStateAtom;
  const canUpdate = useAtomValue(sessionStateAtom, canUpdateServer);
  const updatesDenial = managedUpdatesDenial(useManagedPolicy(), messages);
  const update = useServerUpdate();
  const updatesInstall =
    installation?.kind === "npm-global" || installation?.kind === "t3-launcher";
  const { copyToClipboard } = useCopyToClipboard<{
    command: string;
  }>({
    target: updatesInstall
      ? {
          target: "update command",
          unavailableMessage: msg("Clipboard API is unavailable while copying update command."),
          failureMessage: msg("Failed to copy update command to the clipboard."),
        }
      : {
          target: "relaunch command",
          unavailableMessage: msg("Clipboard API is unavailable while copying relaunch command."),
          failureMessage: msg("Failed to copy relaunch command to the clipboard."),
        },
    onCopy: ({ command }) => {
      toastManager.add({
        type: "success",
        title: updatesInstall ? gt("Update command copied") : gt("Relaunch command copied"),
        description: updatesInstall
          ? gt("Run `{command}` on {serverLabel}, then restart t3 with your usual options.", {
              command,
              serverLabel,
            })
          : gt(
              "Stop t3 on {serverLabel}, then relaunch with `{command}` using the same subcommand and options. This does not update an installed t3 command.",
              {
                command,
                serverLabel,
              },
            ),
      });
    },
    onError: (error) => {
      toastManager.add({
        type: "error",
        title: gt("Could not copy update command"),
        description: error.message,
      });
    },
  });
  const handleUpdate = async () => {
    if (!canUpdateServer(appAtomRegistry.get(sessionStateAtom)) || updatePending) {
      return;
    }
    if (!canUpdateServer(appAtomRegistry.get(sessionStateAtom))) return;
    await update({
      serverLabel,
      selfUpdate,
      desktopAppUpdate,
      targetVersion,
    });
  };
  if (updatesDenial !== undefined) {
    return appearance === "icon" ? (
      <ManagedControl reason={updatesDenial}>
        <Button size="icon-xs" variant="ghost-muted" aria-label={updatesDenial} disabled>
          <CircleArrowUpIcon className="size-3.5" />
        </Button>
      </ManagedControl>
    ) : (
      <span className="text-muted-foreground text-xs">{updatesDenial}</span>
    );
  }
  if (selfUpdate === "desktop-managed" && !desktopAppUpdate) {
    return (
      <span className="text-muted-foreground text-xs">
        <T>Update the desktop app on that machine to update this server.</T>
      </span>
    );
  }
  if (
    refusedCrossing(
      {
        selfUpdate,
        targetVersion,
        channel,
      },
      serverVersion,
    )
  ) {
    return <CrossTrackNote />;
  }
  const manualCommand =
    selfUpdate === null ? manualServerUpdateCommand(targetVersion, installation) : null;
  const actionLabel =
    manualCommand !== null
      ? updatesInstall
        ? gt("Copy update command")
        : gt("Copy relaunch command")
      : (label ??
        gt("Update", {
          $context: "verb, updates the server",
        }));
  const onClick =
    manualCommand !== null
      ? () =>
          copyToClipboard(manualCommand, {
            command: manualCommand,
          })
      : () => void handleUpdate();
  if (appearance === "icon") {
    return (
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              className={className}
              aria-label={gt("{action} for {serverLabel}", {
                action: actionLabel,
                serverLabel,
              })}
              disabled={manualCommand === null && !canUpdate}
              onClick={onClick}
            />
          }
        >
          <CircleArrowUpIcon className="size-3.5" />
        </TooltipTrigger>
        <TooltipPopup side="top">{actionLabel}</TooltipPopup>
      </Tooltip>
    );
  }
  return (
    <Button
      size={size}
      variant={variant}
      className={className}
      disabled={manualCommand === null && !canUpdate}
      onClick={onClick}
    >
      {actionLabel}
    </Button>
  );
}
