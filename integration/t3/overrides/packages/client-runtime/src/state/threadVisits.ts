// @effect-diagnostics globalTimers:off globalDate:off - The tracker runs in atom subscriptions, outside an Effect runtime.
// @effect-diagnostics globalTimers:off globalDate:off - The tracker runs in atom subscriptions, outside an Effect runtime.
import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { parseThreadKey, threadKey } from "./entities.ts";
import { type AtomCommand, runAtomCommand } from "./runtime.ts";
import { claimThreadOpen } from "./threadSearch.ts";
import type { VisitThreadInput } from "../operations/commands.ts";

import { createThreadVisitTracker as createTracker } from "../core/threadVisits.ts";
export { VISIT_DISPATCH_THROTTLE_MS } from "../core/threadVisits.ts";
export interface VisitedShell {
  readonly environmentId: EnvironmentId;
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

export interface ThreadVisitTrackerOptions {
  readonly threadShellAtom: (ref: ScopedThreadRef) => Atom.Atom<VisitedShell | null>;
  readonly sessionGenerationAtom: (environmentId: EnvironmentId) => Atom.Atom<number>;
  readonly visit: AtomCommand<
    { readonly environmentId: EnvironmentId; readonly input: VisitThreadInput },
    unknown,
    unknown
  >;
  /**
   * Servers without visit tracking leave `lastVisitedAt` undefined; a client
   * that keeps its own watermark for them records the visit here instead.
   */
  readonly markLocalVisit?: (ref: ScopedThreadRef, visitedAt: string) => void;
  /**
   * Whether the user can see the thread right now. While false, nothing is
   * recorded; the open and the watermark catch up when it turns true.
   */
  readonly viewingAtom?: Atom.Atom<boolean>;
}

export function createThreadVisitTracker(options: ThreadVisitTrackerOptions) {
  return createTracker<ScopedThreadRef, string, VisitedShell>({
    key: threadKey,
    ref: parseThreadKey,
    threadShellAtom: options.threadShellAtom,
    sessionGenerationAtom: (ref) => options.sessionGenerationAtom(ref.environmentId),
    claimOpen: (ref, now) => claimThreadOpen(ref.environmentId, ref.threadId, now),
    dispatch: (_ref, shell, visitedAt, opened, registry) =>
      runAtomCommand(
        registry,
        options.visit,
        {
          environmentId: shell.environmentId,
          input: { threadId: shell.id, visitedAt, ...(opened ? { opened: true } : {}) },
        },
        { reportFailure: false },
      ),
    ...(options.markLocalVisit === undefined ? {} : { markLocalVisit: options.markLocalVisit }),
    ...(options.viewingAtom === undefined ? {} : { viewingAtom: options.viewingAtom }),
  });
}
