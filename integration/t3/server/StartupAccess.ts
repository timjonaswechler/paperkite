import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import { HttpServer } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import * as ServerConfig from "../../config.ts";
import { resolveHeadlessConnectionString, renderTerminalQrCode } from "./StartupNetwork.ts";

export interface ServerAccessInfo {
  readonly connectionString: string;
}

export const formatHeadlessServeOutput = ({ connectionString }: ServerAccessInfo): string =>
  [
    "Paperkite server is ready.",
    `Connection string: ${connectionString}`,
    "",
    "Warning: authentication is disabled. Anyone who can reach this server can access files and run commands.",
    "Expose it only to a network you trust.",
    "",
    renderTerminalQrCode(connectionString),
    "",
  ].join("\n");

export const issueHeadlessServeAccessInfo = Effect.fn("Paperkite.serverAccessInfo")(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const httpServer = yield* HttpServer.HttpServer;
  const platform = yield* HostProcess.Platform;
  const port = NetAddress.isInetAddress(httpServer.address) ? httpServer.address.port : config.port;
  return {
    connectionString: resolveHeadlessConnectionString(config.host, port, {
      privateNetworkOnly: config.privateNetworkOnly,
      platform,
    }),
  } satisfies ServerAccessInfo;
});
