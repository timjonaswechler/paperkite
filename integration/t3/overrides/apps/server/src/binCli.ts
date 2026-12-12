import { doctorCommand } from "./cli/doctor.ts";
import { policyCommand } from "./cli/policy.ts";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { Command } from "effect/cli";
import * as CliError from "effect/cli/CliError";
import * as PaperkiteRuntime from "./paperkite/integration/Runtime.ts";

import * as NetService from "@t3tools/shared/Net";
import packageJson from "../package.json" with { type: "json" };
import { acpMcpBridgeCommand, acpMcpCallCommand } from "./cli/acpMcpBridge.ts";
import { appCommand } from "./cli/app.ts";
import { browserCommand } from "./cli/browser.ts";
import { extendConnectionAttemptTimeout, keepOutboundFetchOnHttp1 } from "./outboundHttp.ts";
import { sharedServerCommandFlags } from "./cli/config.ts";
import { projectCommand } from "./cli/project.ts";
import { feedbackCommand } from "./cli/feedback.ts";
import { threadCommand } from "./cli/thread.ts";
import { workflowCommand } from "./cli/workflow.ts";
import { runDefaultServerCommand, serveCommand, startCommand } from "./cli/server.ts";
import { updateCommand } from "./cli/update.ts";
import {
  confirmCliInstall,
  inTerminalForeground,
  installCommand,
  offerCliInstall,
} from "./cli/install.ts";
import { uninstallCommand } from "./cli/uninstall.ts";
import { runServiceLauncherCli } from "./cli/serviceLauncher.ts";
import { speechWorkerCommand } from "./cli/speechWorker.ts";
import { claudeHistoryCommand } from "./cli/claudeHistory.ts";
import { serviceCommand } from "./cli/service.ts";
import { servicePreflightCommand } from "./cli/servicePreflight.ts";
import { themeCommand } from "./cli/theme.ts";
import { traceCommand } from "./cli/trace.ts";

const layerCliRuntime = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer);

export const makeCli = (name: "t3" | "paperkite" = "t3") =>
  Command.make(name, { ...sharedServerCommandFlags }).pipe(
    Command.withDescription(
      `Run ${name === "t3" ? "T3 Code" : "Paperkite"} in this terminal and open it in your browser.`,
    ),
    // Retired command names must not fall through to the default positional cwd.
    Command.validate(({ cwd }) =>
      Option.isSome(cwd) &&
      ["auth", "connect", "up", "status", "pair", "environment", "ssh-helper"].includes(cwd.value)
        ? Effect.fail(
            new CliError.UnknownSubcommand({
              subcommand: cwd.value,
              parent: [name],
              suggestions: [],
            }),
          )
        : Effect.void,
    ),
    Command.withHandler(runDefaultServerCommand),
    Command.withSubcommands([
      Command.make("help").pipe(
        Command.withDescription("Show command help."),
        Command.withHandler(() =>
          Effect.fail(new CliError.ShowHelp({ commandPath: [name], errors: [] })),
        ),
      ),
      acpMcpBridgeCommand,
      acpMcpCallCommand,
      startCommand,
      serveCommand,
      appCommand,
      browserCommand,
      projectCommand,
      threadCommand,
      feedbackCommand,
      workflowCommand,
      serviceCommand,
      updateCommand,
      installCommand,
      uninstallCommand,
      // bin.ts runs the bare service invocation; this keeps flags and help working like other commands.
      Command.make("__service-launcher").pipe(
        Command.unlisted,
        // The launcher owns shutdown until its child exits; `runMain` would interrupt that shutdown.
        Command.withHandler(() => Effect.sync(() => void runServiceLauncherCli())),
      ),
      claudeHistoryCommand,
      speechWorkerCommand,

      servicePreflightCommand,
      themeCommand,
      traceCommand,
      doctorCommand,
      policyCommand,
    ]),
  );

export const cli = makeCli();

export function runCli(profile?: typeof PaperkiteRuntime.Profile.Service) {
  extendConnectionAttemptTimeout();
  keepOutboundFetchOnHttp1();
  offerCliInstall({
    args: process.argv.slice(2),
    // A child started over IPC (a service launcher) has no one to answer.
    interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY) && process.send === undefined,
    foreground: inTerminalForeground,
    confirm: confirmCliInstall,
  }).pipe(
    // The offer handles its own errors; even an unexpected defect must not stop the command.
    Effect.catchDefect(() => Effect.succeed(true)),
    Effect.flatMap((proceed) =>
      proceed
        ? Command.run(profile === undefined ? cli : makeCli("paperkite"), {
            version: packageJson.version,
          })
        : Effect.sync(() => {
            process.exitCode = 130;
          }),
    ),
    Effect.scoped,
    Effect.provideService(PaperkiteRuntime.Profile, profile),
    Effect.provide(layerCliRuntime),
    NodeRuntime.runMain,
  );
}
