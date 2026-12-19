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
  const [pending, setPending] = useState<{
    proceed: () => void;
    keep?: (() => void) | undefined;
  } | null>(null);
  function guard(changed: boolean, proceed: () => void, keep?: () => void) {
    if (changed) setPending({ proceed, keep });
    else proceed();
  }
  function keepEditing() {
    setPending(null);
    pending?.keep?.();
  }
  const confirmation = (
    <AlertDialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open) keepEditing();
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{gt("Unsaved changes")}</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction variant="outline" onClick={keepEditing}>
            {gt("Keep editing")}
          </AlertDialogAction>
          <Button
            variant="destructive"
            onClick={() => {
              setPending(null);
              pending?.proceed();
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
