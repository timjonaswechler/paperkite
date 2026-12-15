import { useBlocker } from "@tanstack/react-router";
import * as Equal from "effect/Equal";
import { useGT } from "gt-react";
import { useState } from "react";
import { Button } from "../../components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog";

export function useSettingsLeave(
  dirty: boolean,
  busy: boolean,
  resetDraft: () => void,
  title: string,
) {
  const gt = useGT();
  const [pending, setPending] = useState<(() => void) | null>(null);
  const route = useBlocker({
    disabled: !dirty,
    enableBeforeUnload: true,
    withResolver: true,
    // A settings search result can jump to another section of this same form.
    shouldBlockFn: ({ current, next }) =>
      current.pathname !== next.pathname || !Equal.equals(current.search, next.search),
  });
  const requestLeave = (leave: () => void) => {
    if (busy) return;
    if (dirty) setPending(() => leave);
    else leave();
  };
  const resolve = (discard: boolean) => {
    setPending(null);
    // The settings modal navigates after its closing animation, while the
    // form's router blocker can still be mounted. Release it on confirmation.
    if (discard) resetDraft();
    if (route.status === "blocked") {
      if (discard) route.proceed();
      else route.reset();
    } else if (discard) pending?.();
  };
  const confirmation = (
    <AlertDialog
      open={pending !== null || route.status === "blocked"}
      onOpenChange={(open) => {
        if (!open) resolve(false);
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction variant="outline" onClick={() => resolve(false)}>
            {gt("Keep editing")}
          </AlertDialogAction>
          <Button variant="destructive" onClick={() => resolve(true)}>
            {gt("Discard changes")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
  return { requestLeave, confirmation };
}
