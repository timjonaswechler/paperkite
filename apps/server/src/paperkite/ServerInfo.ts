import * as PaperkiteRuntime from "./integration/Runtime.ts";
import {
  ORCHESTRATION_PROTOCOL_VERSION,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
} from "@t3tools/contracts";
import { type ServerInfo as ServerInfoContract } from "@t3tools/contracts/single-server";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import packageJson from "../../package.json" with { type: "json" };
import { resolveServerInstallation } from "../cli/invocation.ts";
import { resolveServerSelfUpdateCapability } from "../cloud/selfUpdate.ts";
import { resolveServiceLauncherMode } from "../cloud/serviceLauncherClient.ts";
import * as ServerConfig from "../config.ts";
import { databaseMigrationHead } from "../persistence/databaseMigrationHead.ts";
import * as ProcessRunner from "../processRunner.ts";
import { isSpeechPlatformSupported } from "../speech/platform.ts";
import { resolveServerEnvironmentLabel } from "../environment/ServerEnvironmentLabel.ts";
import { detectServerEnvironmentMachineKind } from "../environment/ServerEnvironmentMachine.ts";

export class ServerInfo extends Context.Service<
  ServerInfo,
  { readonly getDescriptor: Effect.Effect<ServerInfoContract> }
>()("t3/paperkite/ServerInfo") {}

function platformOs(platform: NodeJS.Platform): ServerInfoContract["platform"]["os"] {
  switch (platform) {
    case "darwin":
      return "darwin";
    case "linux":
      return "linux";
    case "win32":
      return "windows";
    default:
      return "unknown";
  }
}

function platformArch(architecture: NodeJS.Architecture): ServerInfoContract["platform"]["arch"] {
  switch (architecture) {
    case "arm64":
      return "arm64";
    case "x64":
      return "x64";
    default:
      return "other";
  }
}

const make = Effect.gen(function* () {
  const paperkiteSettlement = yield* PaperkiteRuntime.settlementEnabled;
  const paperkitePullRequests = yield* PaperkiteRuntime.pullRequestsEnabled;
  const paperkiteGit = yield* PaperkiteRuntime.gitEnabled;
  const paperkiteGitHub = yield* PaperkiteRuntime.githubEnabled;
  const paperkiteSourceControl = yield* PaperkiteRuntime.sourceControlEnabled;
  const paperkiteIssues = yield* PaperkiteRuntime.issuesEnabled;
  const paperkitePairing = yield* PaperkiteRuntime.pairingEnabled;
  const path = yield* Path.Path;
  const serverConfig = yield* ServerConfig.ServerConfig;
  const hostPlatform = yield* HostProcess.Platform;
  const hostArchitecture = yield* HostProcess.Architecture;
  const hostLibc = hostPlatform === "linux" ? yield* HostProcess.LinuxLibc : undefined;
  const cwdBaseName = path.basename(serverConfig.cwd).trim();
  const label = yield* resolveServerEnvironmentLabel({ cwdBaseName });
  const machine = yield* detectServerEnvironmentMachineKind();
  const launcher = yield* resolveServiceLauncherMode();
  const serverSelfUpdate = resolveServerSelfUpdateCapability({
    desktopManaged: serverConfig.mode === "desktop",
    launcherManaged: launcher.managed,
  });
  const serverInstallation = serverSelfUpdate === null ? yield* resolveServerInstallation : null;
  // The desktop reports whether it can install updates; requests travel over its control fd.
  const desktopAppUpdate =
    serverSelfUpdate === "desktop-managed" &&
    serverConfig.desktopAppUpdate === true &&
    serverConfig.desktopTelemetryControlFd !== undefined;

  const databaseMigration = databaseMigrationHead(serverConfig.dbPath);
  const descriptor: ServerInfoContract = {
    label,
    platform: {
      os: platformOs(hostPlatform),
      arch: platformArch(hostArchitecture),
      ...(machine === null ? {} : { machine }),
    },
    serverVersion: packageJson.version,
    orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
    ...(databaseMigration === undefined ? {} : { databaseMigration }),
    capabilities: {
      git: paperkiteGit,
      github: paperkiteGitHub,
      sourceControl: paperkiteSourceControl,
      pairing: paperkitePairing,
      additionalEnvironments: false,
      repositoryIdentity: paperkiteGit,
      connectionProbe: true,
      attachmentUploads: true,
      accessTokenRenewal: false,
      questionAttachments: true,
      fileAttachments: { maxUploadBytes: PROVIDER_SEND_TURN_MAX_FILE_BYTES },
      pullRequests: paperkitePullRequests,
      pullRequestChecks: paperkitePullRequests,
      issues: paperkiteIssues,
      linkedThreadRefreshes: paperkitePullRequests,
      issueLinkedThreads: paperkiteIssues,
      issueTrackerAccounts: paperkiteIssues,
      sideChats: true,
      vcsBranchStatus: paperkiteGit,
      inlineMessageContext: true,
      requiredWorktreeBootstrap: paperkiteGit,
      threadSettlement: paperkiteSettlement,
      threadAutoSettlement: paperkiteSettlement,
      storageCleanup: true,
      storageCleanupRun: true,
      databaseStorage: true,
      otlpEndpointCheck: true,
      secretSourceCheck: true,
      projectWorktreeCleanup: paperkiteGit,
      settledWorktreeCleanup: paperkiteGit,
      worktreesDirectory: paperkiteGit,
      ...(hostPlatform === "darwin" ? { fastWorktreeCheckout: paperkiteGit } : {}),
      threadAutoSettlementScope: true,
      threadRestartContinuation: true,
      projectSettingsOverrides: true,
      projectProviderInstanceOverrides: true,
      threadSnooze: true,
      threadForceStop: true,
      environmentThemes: true,
      usageLimitSources: true,
      providerWorkspaceSnapshotsOnDemand: true,
      modelCatalogRefresh: true,
      usagePriceOverrides: true,
      usageModelAliases: true,
      threadPinning: true,
      threadPinReorder: true,
      threadActiveReorder: true,
      threadAutoSettleOptOut: true,
      threadProjectFromScratch: true,
      threadTitleRegeneration: true,
      commandOutputStreaming: true,
      threadVisitedTracking: true,
      threadPullRequests: paperkitePullRequests,
      threadPullRequestWatch: paperkitePullRequests,
      pullRequestStackActions: paperkitePullRequests,
      threadPullRequestLinking: paperkitePullRequests,
      serverResolvedCommandContext: true,
      threadStop: true,
      ...(hostPlatform === "win32" ? {} : { localServerStop: true }),
      previewTunnelSetting: true,
      environmentIcon: true,
      projectCloneTracking: paperkiteGit,
      projectOrganization: true,
      ignoredFileListing: true,
      ignoredFileSearch: true,
      triage: true,
      oneTimeSchedules: true,
      freshContext: true,
      scheduledTaskThreadModes: true,
      npmReleaseLookup: true,
      voiceTranscription: isSpeechPlatformSupported(hostPlatform, hostArchitecture, hostLibc),
      cloudVoiceTranscription: true,
      ...(serverSelfUpdate === null ? {} : { serverSelfUpdate }),
      ...(serverInstallation === null ? {} : { serverInstallation }),
      ...(serverSelfUpdate === "boot-service" || desktopAppUpdate
        ? { serverSelfUpdateProgress: true }
        : {}),
      ...(serverSelfUpdate === "boot-service" ? { serverUpdateStaging: true } : {}),
      ...(desktopAppUpdate ? { desktopAppUpdate: true, desktopAppChannelSwitch: true } : {}),
      serverBrowser: true,
      peerLinks: false,
      agentActivityPublishing: false,
      mcpModeLimitHeader: true,
      linkFence: true,
      linkThreadStream: false,
      linkClientPairing: false,
      linkPairingForLink: false,
      mcpApprovalCodes: paperkitePairing,
      peerLinkPairingCodes: false,
      mcpHostedApproval: false,
      shellThreadFamilies: true,
      shellOlderSettled: true,
      agentFeedback: true,
    },
  };

  return ServerInfo.of({
    getDescriptor: Effect.succeed(descriptor),
  });
});

export const layer = Layer.effect(ServerInfo, make).pipe(Layer.provide(ProcessRunner.layer));
