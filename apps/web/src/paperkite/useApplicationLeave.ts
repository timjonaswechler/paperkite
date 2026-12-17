import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";
import { useComposerDraftStore } from "../composerDraftStore";
import { useStableCallback } from "../hooks/useStableCallback";
import { isThreadRoutePathname, resolveThreadRouteTarget } from "../threadRoutes";

export function useApplicationLeave(
  dirty: () => boolean,
  confirm: (discard: () => void, keep: () => void) => void,
) {
  const router = useRouter();
  const changed = useStableCallback(dirty);
  const ask = useStableCallback(confirm);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep the current workspace mounted until the router can finish or reverse the user's navigation
  useEffect(() => {
    const { history } = router;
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
        if (!changed()) return false;
        if (
          currentLocation.pathname === nextLocation.pathname &&
          (currentLocation.pathname !== "/" ||
            currentLocation.state.paperkiteApplication?.id ===
              nextLocation.state.paperkiteApplication?.id)
        )
          return false;
        // The first send replaces the draft URL while keeping the same editor mounted.
        if (action === "REPLACE") {
          const route = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
          if (route?.kind === "draft") {
            const thread = useComposerDraftStore.getState().getPromotedDraftRedirect(route.draftId);
            if (thread && isThreadRoutePathname(nextLocation.pathname, thread)) return false;
          }
        }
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
  }, [router, changed, ask]);
}
