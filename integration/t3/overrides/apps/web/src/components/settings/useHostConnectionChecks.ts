import { squashAtomCommandFailure } from "@t3tools/client-runtime/single-server/state/runtime";
import type { SshDeviceHostConfig } from "@t3tools/contracts/single-server";
import { AuthSettingsWriteScope } from "@t3tools/contracts/single-server";
import { msg } from "gt-react";
import { useRef, useState } from "react";
import { m } from "../../i18n/messages";
import { device } from "../../state/device";
import { readServerScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  checkDeviceHostConnections,
  deviceHostConnectionKey,
  type DeviceHostCheck,
} from "./deviceHostConnectionChecks";

export function useHostConnectionChecks() {
  const test = useAtomCommand(device.testHost, { reportFailure: false });
  const [checks, setChecks] = useState<Record<string, DeviceHostCheck>>({});
  const running = useRef(new Set<string>());
  const testConnection = (host: SshDeviceHostConfig) => {
    const key = deviceHostConnectionKey(host);
    if (running.current.has(key)) return;
    running.current.add(key);
    let result: DeviceHostCheck = { status: "pending" };
    return checkDeviceHostConnections(
      readServerScope(AuthSettingsWriteScope),
      host,
      async (input) => {
        if (!readServerScope(AuthSettingsWriteScope)) {
          throw new Error(m(msg("This connection cannot test device hosts.")));
        }
        const result = await test(input);
        if (result._tag === "Failure") throw squashAtomCommandFailure(result);
        return result.value;
      },
      (next) => {
        result = next;
        setChecks((current) => ({ ...current, [key]: next }));
      },
    )
      .then(() => result)
      .finally(() => running.current.delete(key));
  };
  return { checks, testConnection };
}
