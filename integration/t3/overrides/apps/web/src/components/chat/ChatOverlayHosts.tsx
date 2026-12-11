import type { MessageId } from "@t3tools/contracts/single-server";
import { useAtomValue } from "@effect/atom-react";
import { T } from "gt-react";
import { Atom } from "effect/reactivity";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { registerThreadOverlay } from "./threadOverlayRetention";

interface PendingRevert {
  readonly turnCount: number;
  readonly messageId: MessageId;
}
const revertConfirmAtom = Atom.make<{
  readonly threadKey: string;
  readonly value: PendingRevert;
} | null>(null).pipe(Atom.keepAlive, Atom.withLabel("chat:revert-confirm"));

registerThreadOverlay((threadKey) => {
  const entry = appAtomRegistry.get(revertConfirmAtom);
  if (entry !== null && entry.threadKey !== threadKey) appAtomRegistry.set(revertConfirmAtom, null);
});

export function openRevertConfirm(threadKey: string, pending: PendingRevert): void {
  appAtomRegistry.set(revertConfirmAtom, { threadKey, value: pending });
}

export function RevertConfirmHost(props: {
  readonly threadKey: string;
  readonly onConfirm: (turnCount: number, messageId: MessageId, restoreFiles: false) => void;
}) {
  const entry = useAtomValue(revertConfirmAtom);
  const pending = entry?.threadKey === props.threadKey ? entry.value : null;
  const close = () => appAtomRegistry.set(revertConfirmAtom, null);
  return (
    <AlertDialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>
            <T>Edit from here?</T>
          </AlertDialogTitle>
          <AlertDialogDescription>
            <T>
              Rewind chat to before this message. Your prompt and attachments return to the
              composer. Files stay unchanged.
            </T>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </AlertDialogClose>
          <Button
            onClick={() => {
              if (pending === null) return;
              close();
              props.onConfirm(pending.turnCount, pending.messageId, false);
            }}
          >
            <T>Revert and keep changes</T>
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
