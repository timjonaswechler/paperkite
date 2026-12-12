import { useAtomValue } from "@effect/atom-react";
import { msg, T, useMessages } from "gt-react";
import { useEffect, useState, useRef } from "react";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/single-server/state/runtime";
import { APP_VERSION } from "../../branding";
import { requestConfirmDialog } from "../../confirmDialog";
import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts/single-server";
import { useQuietThreadShells } from "../../state/entities";
import { useStableCallback } from "../../hooks/useStableCallback";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/single-server/state/models";
import { useAtomCommand } from "../../state/use-atom-command";
import { getProviderUpdateRunOutcome } from "../ProviderUpdateLaunchNotification.logic";
import {
  collectServerUpdateTarget,
  createUpdateEverythingRunner,
  describeUpdateEverything,
  UPDATE_ROW_STATUS_LABELS,
  type ProviderUpdateOutcome,
  type UpdateEverythingPlan,
  type UpdateEverythingProgress,
} from "./updateEverything.logic";
import { useServer } from "../../state/environments";
import { server } from "../../state/server";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { useCheckProviderUpdates, useProviderUpdates } from "../ProviderUpdatesAction";
import {
  ServerUpdateProgress,
  useServerUpdate,
  type ServerUpdateTarget,
} from "../ServerUpdateAction";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { CircleArrowUpIcon } from "lucide-react";
export function SidebarUpdatePill() {
  const current = useServer();
  const state = useAtomValue(server.updateStateAtom);
  const checkProviders = useCheckProviderUpdates();
  const { candidates, updateAll } = useProviderUpdates();
  const updateServer = useServerUpdate();
  const stageServer = useAtomCommand(server.stageServerUpdate, { reportFailure: false });
  const canMaintain = useAtomValue(server.updateServer.permissionAtom());
  const config = current.serverConfig;
  const messages = useMessages();
  const plannedServer = collectServerUpdateTarget(
    {
      label: current.label,
      serverConfig: config,
      connected: current.connection.phase === "connected",
      connectionError: current.connection.lastFailure?.message,
      canMaintain,
      updateState: state,
    },
    APP_VERSION,
    messages,
  );
  const plan: UpdateEverythingPlan = {
    server: plannedServer.target,
    providers: candidates.map((candidate) => ({
      instanceId: candidate.instanceId,
      label: candidate.displayName ?? PROVIDER_DISPLAY_NAMES[candidate.driver] ?? candidate.driver,
      version: candidate.versionAdvisory.latestVersion,
    })),
    skippedServer:
      plannedServer.skipped === null
        ? null
        : { label: current.label, reason: plannedServer.skipped },
  };
  const runningThreads = useQuietThreadShells().filter((thread) =>
    threadRuntimeIsActive(thread.runtime),
  ).length;
  const [execute] = useState(() => createUpdateEverythingRunner());
  const controller = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<{
    plan: UpdateEverythingPlan;
    progress: UpdateEverythingProgress;
  } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- unmount cancels update work that has not been dispatched
  useEffect(() => () => controller.current?.abort(), []);
  const description = describeUpdateEverything(view?.plan ?? plan, view?.progress, messages);
  const hasUpdates = plan.server !== null || plan.providers.length > 0;
  const run = async () => {
    if (controller.current !== null) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    const warning =
      plan.server !== null && runningThreads > 0
        ? config?.settings.continueThreadsAfterServerUpdate === true
          ? messages(
              msg("{count} running threads will continue after the server restarts.", {
                count: runningThreads,
              }),
            )
          : messages(
              msg("{count} running threads will stop when the server restarts.", {
                count: runningThreads,
              }),
            )
        : "";
    const result = await execute({
      plan,
      signal: abort.signal,
      confirm: async () =>
        (await requestConfirmDialog(
          `${describeUpdateEverything(plan, undefined, messages).summary}?${warning ? `\n\n${warning}` : ""}`,
          { initialFocus: "cancel", returnFocus: "keyboard-only" },
        )) ?? false,
      updateProviders: async () =>
        (await updateAll({ quiet: true })).map<ProviderUpdateOutcome>((run) => {
          const outcome = getProviderUpdateRunOutcome(run, messages);
          return {
            instanceId: run.instanceId,
            status: outcome.status,
            message:
              outcome.status === "failed"
                ? outcome.line
                : outcome.status === "updated"
                  ? outcome.message
                  : messages(msg("Provider update interrupted")),
          };
        }),
      updateServer: (target) => updateServer(target, { quiet: true }),
      ...(config?.environment.capabilities.serverUpdateStaging === true
        ? {
            stageServer: (target: ServerUpdateTarget) =>
              stageServer({
                targetVersion: target.targetVersion,
                stageOnly: true,
              }).then((result) =>
                result._tag === "Failure"
                  ? Promise.reject(squashAtomCommandFailure(result))
                  : undefined,
              ),
          }
        : {}),
      onProgress: (progress) => setView({ plan, progress }),
    });
    controller.current = null;
    setBusy(false);
    const failures = [
      result.failure,
      result.server?.status === "failed" ? result.server.message : null,
      ...result.providers.flatMap((provider) =>
        provider.status === "failed" ? [provider.message] : [],
      ),
    ].filter((message) => message !== null);
    if (failures.length > 0)
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: messages(msg("Some updates failed")),
          description: failures.join("\n"),
        }),
      );
  };
  const runStable = useStableCallback(run);
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button size="icon-sm" variant="ghost-muted" aria-label={messages(msg("Updates"))}>
            <CircleArrowUpIcon className="size-4" />
          </Button>
        }
      />
      <PopoverPopup
        side="top"
        align="end"
        padding="compact"
        width="sm"
        finalFocus={(closeType) => closeType === "keyboard"}
      >
        <div className="flex flex-col gap-2">
          {state.status !== "idle" ? <ServerUpdateProgress state={state} /> : null}
          {description.rows.length > 0 ? (
            <ul
              className="flex flex-col gap-2 text-xs"
              aria-label={messages(msg("Update results"))}
            >
              {description.rows.map((row) => (
                <li
                  key={row.kind === "provider" ? `provider:${row.instanceId}` : row.kind}
                  className="flex flex-col gap-0.5"
                >
                  <span className="flex justify-between gap-3">
                    <span>{row.label}</span>
                    <span>{messages(UPDATE_ROW_STATUS_LABELS[row.status])}</span>
                  </span>
                  <span className="text-muted-foreground">{row.version}</span>
                  {row.message ? (
                    <span
                      className={
                        row.status === "failed" || row.status === "interrupted"
                          ? "text-destructive"
                          : "text-muted-foreground"
                      }
                    >
                      {row.message}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">
              <T>No updates available</T>
            </p>
          )}
          {plan.skippedServer ? (
            <p className="text-xs text-muted-foreground">
              {plan.skippedServer.label}: {plan.skippedServer.reason}
            </p>
          ) : null}
          {hasUpdates ? (
            <Button size="xs" disabled={busy} onClick={() => void runStable()}>
              {busy ? <T>Updating…</T> : <T>Update all</T>}
            </Button>
          ) : null}
          {busy ? (
            <Button size="xs" variant="outline" onClick={() => controller.current?.abort()}>
              <T>Cancel remaining work</T>
            </Button>
          ) : view ? (
            <Button size="xs" variant="ghost" onClick={() => setView(null)}>
              <T>Dismiss results</T>
            </Button>
          ) : null}
          <Button
            size="xs"
            variant="outline"
            disabled={busy || current.connection.phase !== "connected"}
            onClick={() => void checkProviders()}
          >
            <T>Check for updates</T>
          </Button>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
