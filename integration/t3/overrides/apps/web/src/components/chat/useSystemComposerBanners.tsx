import type { ConnectionState } from "@t3tools/client-runtime/single-server/connection";
import type { ServerPresentation } from "../../state/environments";
import { msg, useGT, useMessages } from "gt-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { m } from "~/i18n/messages";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useAtomValue } from "@effect/atom-react";
import { useState } from "react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { WifiOffIcon } from "lucide-react";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { serverConnection } from "../../connection/catalog";
import { useServerStateHeldFor } from "../../hooks/useEnvironmentDisconnectDelay";
import { server } from "../../state/server";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";
import { ENVIRONMENT_RECONNECT_WARNING_GRACE_MS } from "../ChatView.logic";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { ServerUpdateAction, serverUpdateStageLabel } from "../ServerUpdateAction";
import { ComposerServerUpdateIcon } from "./ComposerServerUpdateStatus";
import {
  dismissServerUpdateFailure,
  isServerUpdateFailureDismissed,
  resolveServerConfigVersionMismatch,
  resolveServerSelfUpdateCapability,
  supportsDesktopAppUpdate,
} from "../../versionSkew";
export type EnvironmentUnavailableState = {
  readonly label: string;
  readonly connection: ConnectionState;
};
interface SystemComposerBannersInput {
  readonly activeEnvironment: ServerPresentation | null;
  readonly activeEnvironmentUnavailableState: EnvironmentUnavailableState | null;
  readonly serverConfig: ServerPresentation["serverConfig"] | null;
}
export function useSystemComposerBanners(input: SystemComposerBannersInput) {
  const { activeEnvironment, activeEnvironmentUnavailableState, serverConfig } = input;
  const gt = useGT();
  const messages = useMessages();
  const retryEnvironment = useAtomCommand(serverConnection.retryNow, {
    reportFailure: false,
  });
  const activeEnvironmentConnectionPhase = activeEnvironment?.connection.phase ?? "available";
  // Each reconnect attempt gets its own grace period, including a later one to
  // the same environment.
  const reconnectWarningGraceElapsed = useServerStateHeldFor(
    activeEnvironmentConnectionPhase === "connecting" ||
      activeEnvironmentConnectionPhase === "retrying"
      ? activeEnvironmentConnectionPhase
      : null,
    ENVIRONMENT_RECONNECT_WARNING_GRACE_MS,
  );
  const handleReconnectActiveEnvironment = async () => {
    const result = await retryEnvironment();
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Could not reconnect environment")),
          description: thrownErrorMessage(error, m) ?? m(msg("Failed to reconnect.")),
        }),
      );
    }
  };
  const handleReconnectActiveEnvironmentStable = useStableCallback(
    handleReconnectActiveEnvironment,
  );
  const versionMismatch = resolveServerConfigVersionMismatch(serverConfig, messages);
  const versionMismatchServerLabel = gt("server", {
    $context: "noun, the T3 Code server",
  });
  const versionMismatchSelfUpdate = resolveServerSelfUpdateCapability(serverConfig);
  const versionMismatchInstallation = serverConfig?.environment.capabilities.serverInstallation;
  const versionMismatchDesktopAppUpdate = supportsDesktopAppUpdate(serverConfig);
  const serverUpdateState = useAtomValue(server.updateStateAtom);
  const [dismissedServerUpdateState, setDismissedServerUpdateState] = useState<
    typeof serverUpdateState | null
  >(null);
  const serverUpdateFailureDismissed =
    serverUpdateState === dismissedServerUpdateState ||
    isServerUpdateFailureDismissed(serverUpdateState);
  return (() => {
    const items: ComposerBannerStackItem[] = [];
    const updateRunning = serverUpdateState.status === "running";
    const unavailableConnection = activeEnvironmentUnavailableState?.connection ?? null;
    const environmentReconnecting =
      unavailableConnection !== null &&
      (unavailableConnection.phase === "connecting" || unavailableConnection.phase === "retrying");
    const suppressUnavailableBanner =
      environmentReconnecting && (updateRunning || !reconnectWarningGraceElapsed);
    const showUnavailableBanner =
      activeEnvironmentUnavailableState !== null &&
      unavailableConnection !== null &&
      !suppressUnavailableBanner;
    if (showUnavailableBanner) {
      items.push({
        id: "server-unavailable",
        variant: unavailableConnection.phase === "blocked" ? "error" : "warning",
        group: "environment",
        icon: <WifiOffIcon />,
        title: environmentReconnecting
          ? gt("{environment} is reconnecting", {
              environment: activeEnvironmentUnavailableState.label,
            })
          : gt("{environment} is offline", {
              environment: activeEnvironmentUnavailableState.label,
            }),
        description: activeEnvironment?.connection.lastFailure?.message,
        actions: (
          <>
            {unavailableConnection.phase !== "connecting" ? (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => void handleReconnectActiveEnvironmentStable()}
              >
                {environmentReconnecting ? gt("Retry now") : gt("Reconnect")}
              </Button>
            ) : null}
          </>
        ),
      });
    }
    // An available update is offered by the sidebar's update pill; the composer only shows one
    // that is running or failed, since either explains what this thread's server is doing.
    if (serverUpdateState.status !== "idle" && !serverUpdateFailureDismissed) {
      const updateFailed = serverUpdateState.status === "failed";
      items.push({
        id: "server-version",
        variant: updateFailed ? "error" : "default",
        group: "environment",
        icon: <ComposerServerUpdateIcon status={serverUpdateState.status} />,
        title: updateFailed ? gt("Could not update server") : gt("Updating server"),
        description:
          serverUpdateState.status === "failed"
            ? serverUpdateState.message
            : serverUpdateStageLabel(serverUpdateState.stage, messages),
        actions:
          !updateFailed ||
          !versionMismatch ||
          (versionMismatchSelfUpdate === "desktop-managed" &&
            !versionMismatchDesktopAppUpdate) ? undefined : (
            <ServerUpdateAction
              serverLabel={versionMismatchServerLabel}
              selfUpdate={versionMismatchSelfUpdate}
              installation={versionMismatchInstallation}
              desktopAppUpdate={versionMismatchDesktopAppUpdate}
              targetVersion={versionMismatch.clientVersion}
              label={gt("Retry", {
                $context: "verb, retries the server update",
              })}
              variant="ghost"
            />
          ),
        ...(updateFailed
          ? {
              dismissLabel: gt("Dismiss update notice"),
              onDismiss: () => {
                dismissServerUpdateFailure(serverUpdateState);
                setDismissedServerUpdateState(serverUpdateState);
              },
            }
          : {}),
      });
    }
    return items;
  })() as ComposerBannerStackItem[];
}
