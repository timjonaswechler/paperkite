import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { T, useGT, useMessages } from "gt-react";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { accessConfig } from "../../paperkite/McpAccessLabels";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Input } from "../ui/input";
import { WizardFooter, WizardHeader, WizardPanel, WizardPopup } from "../ui/wizard";
const requestAtom = Atom.make<{} | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mcp:use-in-another-app"),
);
export function openUseInAnotherApp(): void {
  appAtomRegistry.set(requestAtom, {});
}
const close = () => appAtomRegistry.set(requestAtom, null);
export function UseInAnotherAppDialogHost() {
  const request = useAtomValue(requestAtom);
  const gt = useGT();
  const m = useMessages();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  if (request === null) return null;
  const access = accessConfig["full-access"];
  const endpoint = new URL("/mcp", window.location.href).href;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <WizardPopup>
        <WizardHeader title={gt("Use Paperkite in another app (MCP)")} />
        <WizardPanel>
          <div className="flex flex-col gap-4 text-sm">
            <div className="flex items-start gap-3">
              <access.icon
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              />
              <div className="space-y-1">
                <p className="font-medium">{m(access.label)}</p>
                <p className="text-muted-foreground">
                  <T>
                    Anyone who can reach this URL can run commands and edit files without signing
                    in.
                  </T>
                </p>
              </div>
            </div>
            <label className="flex flex-col gap-2">
              <span className="font-medium">{gt("URL")}</span>
              <Input
                nativeInput
                readOnly
                value={endpoint}
                onFocus={(event) => event.currentTarget.select()}
              />
            </label>
          </div>
        </WizardPanel>
        <WizardFooter>
          <Button variant="outline" onClick={close}>
            <T>Close</T>
          </Button>
          <Button onClick={() => copyToClipboard(endpoint, undefined)}>
            {isCopied ? <T>Copied</T> : <T>Copy link</T>}
          </Button>
        </WizardFooter>
      </WizardPopup>
    </Dialog>
  );
}
