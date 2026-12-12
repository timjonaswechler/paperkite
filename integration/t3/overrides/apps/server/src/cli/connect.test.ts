import * as NodeServices from "@effect/platform-node/NodeServices";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NetService from "@t3tools/shared/Net";
import * as Layer from "effect/Layer";
import * as RelayClient from "@t3tools/shared/relayClient";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as CliError from "effect/cli/CliError";
import { Command } from "effect/cli";

import { makeCli } from "../binCli.ts";
import { acquireRelayClientForLink } from "./connect.ts";

const managedExecutable = {
  status: "available",
  executablePath: "/tmp/cloudflared",
  source: "managed",
  version: RelayClient.CLOUDFLARED_VERSION,
} as const;

it.effect("does not install the relay client when the user declines the managed download", () =>
  Effect.gen(function* () {
    let installCalls = 0;
    const result = yield* acquireRelayClientForLink(
      {
        resolve: Effect.succeed({
          status: "missing",
          version: RelayClient.CLOUDFLARED_VERSION,
        }),
        install: Effect.sync(() => {
          installCalls += 1;
          return managedExecutable;
        }),
        installWithProgress: () =>
          Effect.sync(() => {
            installCalls += 1;
            return managedExecutable;
          }),
        pruneManagedVersions: Effect.void,
      },
      () => Effect.succeed(false),
      () => Effect.void,
    );

    assert.isTrue(Option.isNone(result));
    assert.equal(installCalls, 0);
  }),
);

const commandPaths = (command: Command.Command.Any, path: string): ReadonlyArray<string> => [
  path,
  ...command.subcommands.flatMap((group) =>
    group.commands.flatMap((child) => commandPaths(child, `${path} ${child.name}`)),
  ),
];

it("does not register desktop, Connect, pairing or additional environment commands, including hidden aliases", () => {
  const paths = commandPaths(makeCli(), "t3");
  for (const path of [
    "t3 app",
    "t3 auth",
    "t3 auth session issue",
    "t3 auth session list",
    "t3 auth session revoke",
    "t3 connect",
    "t3 up",
    "t3 status",
    "t3 pair",
    "t3 environment",
    "t3 ssh-helper",
    "t3 auth pairing",
    "t3 auth connect-device",
  ])
    assert.notInclude(paths, path);
  for (const path of [
    "t3 start",
    "t3 serve",
    "t3 project",
    "t3 thread",
    "t3 workflow",
    "t3 service status",
  ])
    assert.include(paths, path);
});

it.effect("rejects retired commands during parsing without creating or changing a data home", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const parent = yield* fs.makeTempDirectoryScoped({ prefix: "paperkite-cli-removed-" });
    const home = `${parent}/home`;
    yield* fs.makeDirectory(home);
    yield* fs.writeFileString(`${home}/existing.txt`, "keep this data");
    const opened: unknown[] = [];
    const folderCli = makeCli().pipe(
      Command.withHandler((input) =>
        Effect.sync(() => {
          opened.push(input);
        }),
      ),
    );
    for (const args of [
      ["app"],
      ["connect"],
      ["up"],
      ["status"],
      ["pair"],
      ["environment"],
      ["ssh-helper"],
      ["connect", "status"],
      ["auth", "pairing", "create"],
      ["auth", "connect-device", "list"],
    ]) {
      const result = yield* Command.runWith(folderCli, { version: "0.0.0" })([
        ...args,
        "--base-dir",
        home,
      ]).pipe(Effect.result);
      if (result._tag === "Success")
        return yield* Effect.die(new Error("A retired command reached the startup handler."));
      const error = result.failure;
      if (!CliError.isCliError(error))
        return yield* Effect.die(new Error("Expected CLI parsing to reject the retired command."));
      assert.strictEqual(error._tag, "ShowHelp");
      if (error._tag === "ShowHelp") {
        assert.include(["UnknownSubcommand", "UnexpectedArgument"], error.errors[0]?._tag);
      }
      assert.deepStrictEqual(yield* fs.readDirectory(home), ["existing.txt"]);
      assert.strictEqual(yield* fs.readFileString(`${home}/existing.txt`), "keep this data");
    }
    assert.lengthOf(opened, 0);
    yield* Command.runWith(folderCli, { version: "0.0.0" })(["./connect", "--base-dir", home]);
    assert.lengthOf(opened, 1);
    assert.deepInclude(opened[0], { cwd: Option.some("./connect") });
  }).pipe(
    Effect.scoped,
    Effect.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, NetService.layer)),
  ),
);
