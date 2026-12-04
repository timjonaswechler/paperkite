import { msg } from "gt-react";
import { m } from "../i18n/messages";
import { appAtomRegistry, subscribeAtomChanges } from "../rpc/atomRegistry";
import { serverConfigAtom, serverConfigEventAtom } from "../state/server";
import { KeybindingsConfigWarning } from "./KeybindingsConfigWarning";
import { createKeybindingsUpdateToastController } from "./KeybindingsUpdateToast.logic";
import { stackedThreadToast, toastManager } from "./ui/toast";
export function startKeybindingsUpdateToasts(): () => void {
  const controller = createKeybindingsUpdateToastController({});
  return subscribeAtomChanges(serverConfigEventAtom, (event) => {
    const decision = controller.handle(event);
    if (!decision) return;
    if (decision._tag === "Success") return;
    const serverConfig = appAtomRegistry.get(serverConfigAtom);
    toastManager.add(
      stackedThreadToast({
        type: "warning",
        title: m(msg("Invalid keybindings configuration")),
        description: (
          <KeybindingsConfigWarning
            message={decision.message}
            configPath={serverConfig?.keybindingsConfigPath ?? null}
            availableEditors={serverConfig?.availableEditors ?? []}
          />
        ),
      }),
    );
  });
}
