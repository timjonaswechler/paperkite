import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type DeviceHostSummary,
  type DevicePlatformAvailability,
  SshDeviceHostConfig,
} from "@t3tools/contracts/single-server";
import * as Schema from "effect/Schema";
import { msg } from "gt-react";
import { m } from "../../i18n/messages";

export type DeviceHostCheck =
  | {
      status: "pending";
    }
  | {
      status: "local";
    }
  | {
      status: "connected";
      platforms: ReadonlyArray<DevicePlatformAvailability>;
      tools?: DeviceHostSummary["tools"];
    }
  | {
      status: "failed";
      error: string;
    };
const decodeDeviceHostDraft = Schema.decodeUnknownOption(SshDeviceHostConfig);
export function parseDeviceHostDraft(host: SshDeviceHostConfig) {
  const { identityFile, ...rest } = host;
  return decodeDeviceHostDraft({
    ...rest,
    ...(identityFile?.trim() ? { identityFile: identityFile.trim() } : {}),
  });
}
export function deviceHostConnectionKey(host: SshDeviceHostConfig) {
  return JSON.stringify([host.target.trim(), host.port, host.identityFile?.trim() || undefined]);
}
export async function checkDeviceHostConnections(
  connected: boolean,
  host: SshDeviceHostConfig,
  probe: (host: SshDeviceHostConfig) => Promise<DeviceHostSummary>,
  report: (result: DeviceHostCheck) => void,
) {
  {
    report({ status: "pending" });
    try {
      if (!connected) throw new Error(m(msg("Environment disconnected")));
      const result = await probe(host);
      report(
        result.kind === "local"
          ? { status: "local" }
          : {
              status: "connected",
              platforms: result.platforms,
              ...(result.tools ? { tools: result.tools } : {}),
            },
      );
    } catch (error) {
      report({
        status: "failed",
        error:
          error instanceof Error ? (thrownErrorMessage(error, m) ?? error.message) : String(error),
      });
    }
  }
}
