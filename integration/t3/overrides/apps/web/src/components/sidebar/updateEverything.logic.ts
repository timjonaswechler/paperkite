import {
  managedNightlyDeniedMessage,
  managedUpdatesDenial,
} from "@t3tools/client-runtime/contract-labels";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type {
  DesktopUpdateChannel,
  ProviderInstanceId,
  ServerConfig,
} from "@t3tools/contracts/single-server";
import { cliReleaseChannelOf } from "@t3tools/shared/cliRelease";
import { msg } from "gt-react";
import { m, type MessageResolver } from "~/i18n/messages";
import {
  resolveServerSelfUpdateCapability,
  resolveVersionMismatch,
  supportsDesktopAppUpdate,
} from "~/versionSkew";
import type { ServerUpdateState } from "~/state/serverUpdates";
import type { ServerUpdateOutcome, ServerUpdateTarget } from "../ServerUpdateAction";

export const channelSwitchLabel = (channel: DesktopUpdateChannel, resolve: MessageResolver = m) =>
  channel === "nightly"
    ? resolve(msg("Nightly", { $context: "release track" }))
    : resolve(msg("Stable", { $context: "release track" }));

export interface UpdateEverythingServer {
  readonly label: string;
  readonly serverConfig: {
    readonly environment: ServerConfig["environment"];
    readonly managedPolicy?: ServerConfig["managedPolicy"] | undefined;
  } | null;
  readonly connected: boolean;
  readonly connectionError?: string | null | undefined;
  readonly canMaintain: boolean;
  readonly updateState: ServerUpdateState;
}

export function collectServerUpdateTarget(
  server: UpdateEverythingServer,
  targetVersion: string,
  resolve: MessageResolver = m,
): { readonly target: ServerUpdateTarget | null; readonly skipped: string | null } {
  const config = server.serverConfig;
  const skip = (reason: string) => ({ target: null, skipped: reason });
  if (
    config !== null &&
    resolveVersionMismatch(config.environment.serverVersion, targetVersion) === null
  )
    return { target: null, skipped: null };
  if (!server.connected) return skip(server.connectionError ?? resolve(msg("not connected")));
  if (config === null) return skip(resolve(msg("still loading")));
  if (!server.canMaintain) return skip(resolve(msg("no permission")));
  if (server.updateState.status === "running") return skip(resolve(msg("already updating")));
  const selfUpdate = resolveServerSelfUpdateCapability(config);
  const denial =
    managedUpdatesDenial(config.managedPolicy, resolve) ??
    (config.managedPolicy?.limits?.updates?.allowNightly === false &&
    selfUpdate !== "desktop-managed" &&
    cliReleaseChannelOf(targetVersion) !== "stable"
      ? managedNightlyDeniedMessage(config.managedPolicy.organization, resolve)
      : undefined);
  if (denial !== undefined) return skip(denial);
  if (selfUpdate === null) return skip(resolve(msg("needs a manual update")));
  const desktopAppUpdate = supportsDesktopAppUpdate(config);
  if (selfUpdate === "desktop-managed" && !desktopAppUpdate)
    return skip(resolve(msg("update the desktop app on this server")));
  const channel = cliReleaseChannelOf(config.environment.serverVersion);
  if (
    channel !== cliReleaseChannelOf(targetVersion) &&
    (selfUpdate !== "desktop-managed" || channel === "stable")
  )
    return skip(resolve(msg("on the {channel} channel", { channel })));
  return {
    target: {
      serverLabel: server.label,
      selfUpdate,
      installation: config.environment.capabilities.serverInstallation,
      desktopAppUpdate,
      targetVersion,
    },
    skipped: null,
  };
}

export interface UpdateProviderTarget {
  readonly instanceId: ProviderInstanceId;
  readonly label: string;
  readonly version: string;
}
export interface UpdateEverythingPlan {
  readonly desktop: { readonly version: string; readonly downloaded: boolean } | null;
  readonly server: ServerUpdateTarget | null;
  readonly providers: readonly UpdateProviderTarget[];
  readonly skippedServer: { readonly label: string; readonly reason: string } | null;
}
export interface ProviderUpdateOutcome {
  readonly instanceId: ProviderInstanceId;
  readonly status: "updated" | "failed" | "interrupted";
  readonly message: string | null;
}
// An accepted desktop install is a restart handoff, not proof the new app has launched.
export type DesktopUpdateOutcome =
  | { readonly status: "downloaded" | "restarting" | "postponed" }
  | { readonly status: "failed"; readonly message: string };
export interface UpdateEverythingResult {
  readonly status: "completed" | "cancelled";
  readonly desktop: DesktopUpdateOutcome | null;
  readonly server: ServerUpdateOutcome | null;
  readonly providers: readonly ProviderUpdateOutcome[];
  readonly stagingFailure: string | null;
  readonly failure: string | null;
}
export type UpdateEverythingPhase =
  | "confirming"
  | "providers"
  | "server"
  | "download"
  | "restart"
  | "installing"
  | "settled";
export interface UpdateEverythingProgress {
  readonly phase: UpdateEverythingPhase;
  readonly result: UpdateEverythingResult;
}
export const UPDATE_ROW_STATUS_LABELS: Record<UpdateRowStatus, string> = {
  waiting: msg("Waiting"),
  updating: msg("Updating…"),
  downloading: msg("Downloading…"),
  restarting: msg("Restarting…"),
  updated: msg("Updated"),
  downloaded: msg("Downloaded"),
  postponed: msg("Restart later"),
  skipped: msg("Skipped"),
  failed: msg("Failed"),
  interrupted: msg("Interrupted"),
};
export type UpdateRowStatus =
  | "waiting"
  | "updating"
  | "downloading"
  | "restarting"
  | "updated"
  | "downloaded"
  | "postponed"
  | "skipped"
  | "failed"
  | "interrupted";
export type UpdateEverythingRow = {
  readonly label: string;
  readonly version: string;
  readonly status: UpdateRowStatus;
  readonly message: string | null;
} & (
  | { readonly kind: "desktop" }
  | { readonly kind: "server" }
  | { readonly kind: "provider"; readonly instanceId: ProviderInstanceId }
);

export function describeUpdateEverything(
  plan: UpdateEverythingPlan,
  progress?: UpdateEverythingProgress,
  resolve: MessageResolver = m,
): { readonly summary: string; readonly rows: readonly UpdateEverythingRow[] } {
  const result = progress?.result;
  const pending: UpdateRowStatus = result?.status === "cancelled" ? "skipped" : "waiting";
  const rows: UpdateEverythingRow[] = [];
  if (plan.desktop) {
    const outcome = result?.desktop;
    rows.push({
      kind: "desktop",
      label: resolve(msg("This app")),
      version: plan.desktop.version,
      status:
        progress?.phase === "installing"
          ? "restarting"
          : (outcome?.status ??
            (progress && progress.phase !== "confirming" && progress.phase !== "settled"
              ? "downloading"
              : pending)),
      message: outcome?.status === "failed" ? outcome.message : null,
    });
  }
  if (plan.server) {
    const outcome = result?.server;
    rows.push({
      kind: "server",
      label: plan.server.serverLabel,
      version: plan.server.targetVersion,
      status: outcome?.status ?? (progress?.phase === "server" ? "updating" : pending),
      message: outcome?.status === "failed" ? outcome.message : (result?.stagingFailure ?? null),
    });
  }
  for (const provider of plan.providers) {
    const outcome = result?.providers.find((entry) => entry.instanceId === provider.instanceId);
    rows.push({
      kind: "provider",
      ...provider,
      status: outcome?.status ?? (progress?.phase === "providers" ? "updating" : pending),
      message: outcome?.message ?? null,
    });
  }
  return {
    summary:
      updateTargetsSentence(
        "update",
        {
          app: plan.desktop !== null,
          servers: plan.server === null ? 0 : 1,
          providers: plan.providers.length,
        },
        resolve,
      ) ?? resolve(msg("No updates available")),
    rows,
  };
}

export interface UpdateEverythingSteps {
  readonly plan: UpdateEverythingPlan;
  readonly confirm: () => Promise<boolean>;
  readonly updateProviders: () => Promise<readonly ProviderUpdateOutcome[]>;
  readonly updateServer: (target: ServerUpdateTarget) => Promise<ServerUpdateOutcome>;
  readonly stageServer?: (target: ServerUpdateTarget) => Promise<void>;
  readonly downloadDesktop?: () => Promise<boolean>;
  readonly confirmRestart: () => Promise<boolean>;
  readonly installDesktop: () => Promise<boolean>;
  /** Stops work not yet dispatched; accepted provider/server updates are not rolled back. */
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: UpdateEverythingProgress) => void;
}

function failureMessage(error: unknown): string {
  return thrownErrorMessage(error, m) ?? m(msg("Update failed."));
}
type Settled<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly message: string };
async function settle<A>(work: () => Promise<A>): Promise<Settled<A>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return { ok: false, message: failureMessage(error) };
  }
}

/** Stage/download concurrently, finish provider work before restarting the server, install this app last. */
export async function runUpdateEverything(
  steps: UpdateEverythingSteps,
): Promise<UpdateEverythingResult> {
  const { plan } = steps;
  let result: UpdateEverythingResult = {
    status: "completed",
    desktop: null,
    server: null,
    providers: [],
    stagingFailure: null,
    failure: null,
  };
  const emit = (phase: UpdateEverythingPhase) => steps.onProgress?.({ phase, result });
  const cancelled = () => steps.signal?.aborted === true;
  const finish = () => {
    emit("settled");
    return result;
  };
  emit("confirming");
  const confirmation: Settled<boolean> = cancelled()
    ? { ok: true, value: false }
    : await settle(steps.confirm);
  if (!confirmation.ok || !confirmation.value || cancelled()) {
    result = {
      ...result,
      status: "cancelled",
      failure: confirmation.ok ? null : confirmation.message,
    };
    return finish();
  }
  emit("providers");
  if (cancelled()) {
    result = { ...result, status: "cancelled" };
    return finish();
  }
  // Attach rejection handlers immediately; staging can fail while provider work is still pending.
  const target = plan.server;
  const stageServer = steps.stageServer;
  const staged = target && stageServer ? settle(() => stageServer(target)) : null;
  const downloaded: Promise<Settled<boolean>> | null = plan.desktop
    ? plan.desktop.downloaded
      ? Promise.resolve({ ok: true, value: true })
      : cancelled()
        ? null
        : steps.downloadDesktop
          ? settle(steps.downloadDesktop)
          : Promise.resolve({ ok: false, message: m(msg("Desktop download is not available")) })
    : null;
  const skipProviders = cancelled();
  if (skipProviders) result = { ...result, status: "cancelled" };
  else if (plan.providers.length > 0) {
    const providers = await settle(steps.updateProviders);
    result = {
      ...result,
      providers: providers.ok
        ? plan.providers.map(
            (target) =>
              providers.value.find((entry) => entry.instanceId === target.instanceId) ?? {
                instanceId: target.instanceId,
                status: "interrupted",
                message: m(msg("Provider update interrupted")),
              },
          )
        : plan.providers.map((target) => ({
            instanceId: target.instanceId,
            status: "failed",
            message: providers.message,
          })),
    };
  }
  emit("server");
  if (target) {
    const stage = await staged;
    if (stage && !stage.ok) result = { ...result, stagingFailure: stage.message };
    // Staging is an optimization; the authoritative updater retries its own preflight/download.
    const skipServer = cancelled();
    if (skipServer) result = { ...result, status: "cancelled" };
    const server: Settled<ServerUpdateOutcome> = skipServer
      ? { ok: true, value: { status: "skipped" } }
      : await settle(() => steps.updateServer(target));
    result = {
      ...result,
      server: server.ok ? server.value : { status: "failed", message: server.message },
    };
  }
  emit("download");
  const download = await downloaded;
  if (download) {
    result = {
      ...result,
      desktop:
        download.ok && download.value
          ? { status: "downloaded" }
          : {
              status: "failed",
              message: download.ok ? m(msg("Could not download update")) : download.message,
            },
    };
    if (result.desktop?.status === "downloaded") {
      emit("restart");
      const restart: Settled<boolean> = cancelled()
        ? { ok: true, value: false }
        : await settle(steps.confirmRestart);
      if (!restart.ok)
        result = { ...result, desktop: { status: "failed", message: restart.message } };
      else if (!restart.value || cancelled())
        result = {
          ...result,
          status: cancelled() ? "cancelled" : result.status,
          desktop: { status: "postponed" },
        };
      else {
        emit("installing");
        if (cancelled()) {
          result = { ...result, status: "cancelled", desktop: { status: "postponed" } };
          return finish();
        }
        const installed = await settle(steps.installDesktop);
        result = {
          ...result,
          desktop:
            installed.ok && installed.value
              ? { status: "restarting" }
              : {
                  status: "failed",
                  message: installed.ok ? m(msg("Could not install update")) : installed.message,
                },
        };
      }
    }
  }
  return finish();
}

/** A caller owns one runner; repeated clicks share its complete confirmation/update lifecycle. */
export function createUpdateEverythingRunner() {
  let pending: Promise<UpdateEverythingResult> | null = null;
  return (steps: UpdateEverythingSteps): Promise<UpdateEverythingResult> => {
    if (pending) return pending;
    const running = runUpdateEverything(steps).finally(() => {
      pending = null;
    });
    pending = running;
    return running;
  };
}

function updateTargetsSentence(
  verb: "update" | "updated",
  targets: { readonly app: boolean; readonly servers: number; readonly providers: number },
  resolve: MessageResolver,
): string | null {
  const { app, servers, providers } = targets;
  const values = { servers, providers };
  const update = verb === "update";
  if (app && servers > 0 && providers > 0)
    return resolve(
      update
        ? msg(
            "Update this app, {servers, plural, one {{servers} server} other {{servers} servers}}, and {providers, plural, one {{providers} provider} other {{providers} providers}}",
            values,
          )
        : msg(
            "Updated this app, {servers, plural, one {{servers} server} other {{servers} servers}}, and {providers, plural, one {{providers} provider} other {{providers} providers}}",
            values,
          ),
    );
  if (app && servers > 0)
    return resolve(
      update
        ? msg(
            "Update this app and {servers, plural, one {{servers} server} other {{servers} servers}}",
            values,
          )
        : msg(
            "Updated this app and {servers, plural, one {{servers} server} other {{servers} servers}}",
            values,
          ),
    );
  if (app && providers > 0)
    return resolve(
      update
        ? msg(
            "Update this app and {providers, plural, one {{providers} provider} other {{providers} providers}}",
            values,
          )
        : msg(
            "Updated this app and {providers, plural, one {{providers} provider} other {{providers} providers}}",
            values,
          ),
    );
  if (servers > 0 && providers > 0)
    return resolve(
      update
        ? msg(
            "Update {servers, plural, one {{servers} server} other {{servers} servers}} and {providers, plural, one {{providers} provider} other {{providers} providers}}",
            values,
          )
        : msg(
            "Updated {servers, plural, one {{servers} server} other {{servers} servers}} and {providers, plural, one {{providers} provider} other {{providers} providers}}",
            values,
          ),
    );
  if (app) return update ? resolve(msg("Update this app")) : resolve(msg("Updated this app"));
  if (servers > 0)
    return resolve(
      update
        ? msg("Update {servers, plural, one {{servers} server} other {{servers} servers}}", values)
        : msg(
            "Updated {servers, plural, one {{servers} server} other {{servers} servers}}",
            values,
          ),
    );
  if (providers > 0)
    return resolve(
      update
        ? msg(
            "Update {providers, plural, one {{providers} provider} other {{providers} providers}}",
            values,
          )
        : msg(
            "Updated {providers, plural, one {{providers} provider} other {{providers} providers}}",
            values,
          ),
    );
  return null;
}
