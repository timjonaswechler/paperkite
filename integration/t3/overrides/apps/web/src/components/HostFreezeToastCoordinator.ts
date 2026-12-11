import { hostFreezeNotice } from "@t3tools/client-runtime/connection/host-freeze";
import { m } from "../i18n/messages";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { serverConfigAtom } from "../state/server";
import { toastManager } from "./ui/toast";
export function startHostFreezeToasts(): () => void {
  const shown = new Set<string>();
  return appAtomRegistry.subscribe(
    serverConfigAtom,
    (config) => {
      const stall = config?.lastEventLoopStall;
      if (!stall || shown.has(stall.detectedAt)) return;
      shown.add(stall.detectedAt);
      const notice = hostFreezeNotice(config.environment.label, stall, m);
      if (notice)
        toastManager.add({
          type: "warning",
          ...notice,
        });
    },
    {
      immediate: true,
    },
  );
}
