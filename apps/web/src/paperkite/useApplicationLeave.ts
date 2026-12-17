import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { useStableCallback } from "../hooks/useStableCallback";

export function useApplicationLeave(
  dirty: () => boolean,
  confirm: (discard: () => void, keep: () => void) => void,
) {
  const { history } = useRouter();
  const changed = useStableCallback(dirty);
  const ask = useStableCallback(confirm);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the current workspace mounted until the router can finish or reverse the user's navigation
  useEffect(() => {
    let pending: { result: Promise<boolean>; offset: number } | null = null;
    return history.block({
      enableBeforeUnload: changed,
      blockerFn({ currentLocation, nextLocation, action }) {
        const traversing = action !== "PUSH" && action !== "REPLACE";
        const offset = currentLocation.state.__TSR_index - nextLocation.state.__TSR_index;
        if (pending) {
          if (!traversing) return true;
          pending.offset = offset;
          return pending.result;
        }
        if (currentLocation.pathname === nextLocation.pathname || !changed()) return false;
        const { promise, resolve } = Promise.withResolvers<boolean>();
        const attempt = { result: promise, offset };
        pending = attempt;
        ask(
          () => {
            pending = null;
            resolve(false);
          },
          () => {
            pending = null;
            if (!traversing) return resolve(true);
            if (!attempt.offset) return resolve(false);
            // TanStack reverts every blocked pop with go(1). Return to the exact
            // entry instead, even after Forward or several rapid Back presses.
            const unsubscribe = history.subscribe(() => {
              unsubscribe();
              resolve(false);
            });
            history.go(attempt.offset);
          },
        );
        return promise;
      },
    });
  }, [history, changed, ask]);
}
