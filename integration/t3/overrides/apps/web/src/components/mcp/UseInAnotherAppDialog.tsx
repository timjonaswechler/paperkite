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
  const current = true;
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
          {current ? (
            <>
              <p>{m(accessConfig["full-access"].label)}</p>
              <p>{m(accessConfig["full-access"].description)}</p>
              <Input nativeInput readOnly value={endpoint} aria-label={gt("URL")} />
              <code>unsafe-no-auth</code>
            </>
          ) : (
            <p>{gt("Connect to an environment first.")}</p>
          )}
        </WizardPanel>
        <WizardFooter>
          <Button variant="outline" onClick={close}>
            <T>Close</T>
          </Button>
          <Button disabled={!current} onClick={() => copyToClipboard(endpoint, undefined)}>
            {isCopied ? <T>Copied</T> : <T>Copy link</T>}
          </Button>
        </WizardFooter>
      </WizardPopup>
    </Dialog>
  );
}
