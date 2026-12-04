// @effect-diagnostics globalTimers:off globalDate:off - The tracker runs in atom subscriptions, outside an Effect runtime.
import type { ThreadId } from "@t3tools/contracts";
import { AsyncResult, Atom, type AtomRegistry } from "effect/reactivity";
import type { AtomCommandResult } from "./atomRuntime.ts";
// During an active turn the thread's updatedAt advances several times per
// second, and every server-side visit is a full command dispatch plus a
// broadcast to all shell subscribers.
export const VISIT_DISPATCH_THROTTLE_MS = 10_000;

const IDLE_TRACKER: Atom.Atom<void> = Atom.make(undefined).pipe(
  Atom.withLabel("thread-visit-tracker:idle"),
);

export interface VisitedShell {
  readonly id: ThreadId;
  readonly updatedAt: string;
  readonly lastVisitedAt?: string | null | undefined;
  readonly latestRun: { readonly completedAt: string | null } | null;
  /**
   * When a scheduled wake the user is looking at took effect. A wake later
   * than `updatedAt` is an update the server never sent, so the watermark
   * advances to it, and at once: leaving within the throttle would cancel
   * the dispatch and keep the thread marked Woke.
   */
  readonly wokeAt?: string | null | undefined;
}

export interface ThreadVisitTrackerPorts<Ref, Key extends string, Shell extends VisitedShell> {
  readonly key: (ref: Ref) => Key;
  readonly ref: (key: Key) => Ref;
  readonly threadShellAtom: (ref: Ref) => Atom.Atom<Shell | null>;
  readonly sessionGenerationAtom: (ref: Ref) => Atom.Atom<number>;
  readonly claimOpen: (ref: Ref, now: number) => boolean;
  readonly dispatch: (
    ref: Ref,
    shell: Shell,
    visitedAt: string,
    opened: boolean,
    registry: AtomRegistry.AtomRegistry,
  ) => Promise<AtomCommandResult<unknown, unknown>>;
  readonly markLocalVisit?: (ref: Ref, visitedAt: string) => void;
  readonly viewingAtom?: Atom.Atom<boolean>;
}

/**
 * While mounted and `viewingAtom` holds, a tracker counts as the user viewing the thread: mounting it
 * records one open (which also feeds search ranking), and every shell update
 * after that advances the visit watermark, throttled while a run streams.
 */
export function createThreadVisitTracker<Ref, Key extends string, Shell extends VisitedShell>(
  options: ThreadVisitTrackerPorts<Ref, Key, Shell>,
) {
  const family = Atom.family((key: Key) => {
    const ref = options.ref(key);
    return Atom.make((get) => {
      const registry = get.registry;
      // Showing the thread is the open, whether or not its shell has arrived;
      // the shell only decides when the server hears about it.
      // Recorded even when the server cannot take opens, so recents follow
      // it. A palette pick already sent the open with its query.
      let openPending = options.claimOpen(ref, Date.now());
      // Dedupe per watermark: the shell updates again before the command's echo
      // lands. It also keeps a mark-unread on the open thread sticky, since the
      // rewind leaves updatedAt untouched.
      let lastDispatchedUpdatedAt: string | null = null;
      let lastAcceptedUpdatedAt: string | null = null;
      let retryPending = false;
      const sessionGenerationAtom = options.sessionGenerationAtom(ref);
      let lastDispatchGeneration = registry.get(sessionGenerationAtom);
      let active = true;
      let lastDispatchAt = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const clearTimer = () => {
        if (timer === undefined) return;
        clearTimeout(timer);
        timer = undefined;
      };
      get.addFinalizer(() => {
        active = false;
        clearTimer();
      });

      const accept = (visitedAt: string) => {
        const visitedAtMs = Date.parse(visitedAt);
        if (Number.isNaN(visitedAtMs)) return;
        if (lastAcceptedUpdatedAt === null || visitedAtMs > Date.parse(lastAcceptedUpdatedAt))
          lastAcceptedUpdatedAt = visitedAt;
      };

      const dispatch = (shell: Shell, visitedAt: string, opened: boolean) => {
        clearTimer();
        retryPending = false;
        lastDispatchedUpdatedAt = visitedAt;
        lastDispatchAt = Date.now();
        lastDispatchGeneration = registry.get(sessionGenerationAtom);
        void options.dispatch(ref, shell, visitedAt, opened, registry).then((result) => {
          if (!active) return;
          if (!AsyncResult.isFailure(result)) {
            accept(visitedAt);
            return;
          }
          // Keep acceptance across a subsequent mark-unread, even if the ack was lost.
          if (
            lastAcceptedUpdatedAt !== null &&
            Date.parse(lastAcceptedUpdatedAt) >= Date.parse(visitedAt)
          )
            return;
          if (lastDispatchedUpdatedAt !== visitedAt) return;
          if (opened) openPending = true;
          retryPending = true;
          onShell(registry.get(options.threadShellAtom(ref)));
        });
      };

      const onShell = (shell: Shell | null) => {
        clearTimer();
        if (shell === null) return;
        if (options.viewingAtom && !registry.get(options.viewingAtom)) return;

        const shellUpdatedAtMs = Date.parse(shell.updatedAt);
        if (Number.isNaN(shellUpdatedAtMs)) return;
        const wokeAtMs = shell.wokeAt ? Date.parse(shell.wokeAt) : NaN;
        const wakeIsLatest = wokeAtMs > shellUpdatedAtMs;
        const visitedAt = wakeIsLatest && shell.wokeAt ? shell.wokeAt : shell.updatedAt;
        const updatedAtMs = wakeIsLatest ? wokeAtMs : shellUpdatedAtMs;
        if (shell.lastVisitedAt === undefined) {
          options.markLocalVisit?.(ref, visitedAt);
          return;
        }
        if (shell.lastVisitedAt) accept(shell.lastVisitedAt);
        if (
          retryPending &&
          lastAcceptedUpdatedAt !== null &&
          lastDispatchedUpdatedAt !== null &&
          Date.parse(lastAcceptedUpdatedAt) >= Date.parse(lastDispatchedUpdatedAt)
        ) {
          retryPending = false;
          openPending = false;
        }
        // A rejected visit waits for a new session, even if streaming changes the shell.
        if (retryPending && registry.get(sessionGenerationAtom) === lastDispatchGeneration) return;
        const elapsed = Date.now() - lastDispatchAt;
        if (retryPending && elapsed < VISIT_DISPATCH_THROTTLE_MS) {
          timer = setTimeout(
            () => onShell(registry.get(options.threadShellAtom(ref))),
            VISIT_DISPATCH_THROTTLE_MS - elapsed,
          );
          return;
        }
        // The open rides on the first visit the server hears, however late
        // the shell arrives, so it still counts toward search ranking.
        if (openPending) {
          openPending = false;
          dispatch(shell, visitedAt, true);
          return;
        }
        const lastVisitedAtMs = shell.lastVisitedAt ? Date.parse(shell.lastVisitedAt) : NaN;
        if (!Number.isNaN(lastVisitedAtMs) && lastVisitedAtMs >= updatedAtMs) {
          // Already seen, so a later mark-unread stays sticky even when no open was sent.
          if (lastDispatchedUpdatedAt === null || Date.parse(lastDispatchedUpdatedAt) < updatedAtMs)
            lastDispatchedUpdatedAt = visitedAt;
          return;
        }
        if (
          !retryPending &&
          lastDispatchedUpdatedAt !== null &&
          Date.parse(lastDispatchedUpdatedAt) >= updatedAtMs
        )
          return;

        const completedAtMs = shell.latestRun?.completedAt
          ? Date.parse(shell.latestRun.completedAt)
          : NaN;
        const hasUnseenCompletion =
          !Number.isNaN(completedAtMs) &&
          (Number.isNaN(lastVisitedAtMs) || completedAtMs > lastVisitedAtMs);
        if (hasUnseenCompletion || wakeIsLatest || elapsed >= VISIT_DISPATCH_THROTTLE_MS) {
          dispatch(shell, visitedAt, false);
          return;
        }
        timer = setTimeout(
          () => dispatch(shell, visitedAt, false),
          VISIT_DISPATCH_THROTTLE_MS - elapsed,
        );
      };

      // `subscribe`, not `get`: a rebuild would reset the open and throttle
      // state on every streaming tick.
      get.subscribe(options.threadShellAtom(ref), onShell, { immediate: true });
      get.subscribe(sessionGenerationAtom, () =>
        onShell(registry.get(options.threadShellAtom(ref))),
      );
      if (options.viewingAtom)
        get.subscribe(options.viewingAtom, () =>
          onShell(registry.get(options.threadShellAtom(ref))),
        );
    }).pipe(Atom.withLabel(`thread-visit-tracker:${key}`));
  });
  return (ref: Ref | null) => (ref === null ? IDLE_TRACKER : family(options.key(ref)));
}
