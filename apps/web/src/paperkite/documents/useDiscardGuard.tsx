import { useGT } from "gt-react";
import { useState } from "react";
import {
  AlertDialog,
  AlertDialogPopup,
  AlertDialogTitle,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogAction,
} from "../../components/ui/alert-dialog";
import { Button } from "../../components/ui/button";

export function useDiscardGuard() {
  const gt = useGT();
  const [pending, setPending] = useState<(() => void) | null>(null);
  function guard(changed: boolean, proceed: () => void) {
    if (changed) setPending(() => proceed);
    else proceed();
  }
  const confirmation = (
    <AlertDialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open) setPending(null);
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{gt("Unsaved changes")}</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction variant="outline" onClick={() => setPending(null)}>
            {gt("Keep editing")}
          </AlertDialogAction>
          <Button
            variant="destructive"
            onClick={() => {
              setPending(null);
              pending?.();
            }}
          >
            {gt("Discard changes")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
  return { guard, confirmation };
}
