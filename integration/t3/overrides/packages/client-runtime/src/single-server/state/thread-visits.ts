import type { ThreadId } from "@t3tools/contracts";
import type { ThreadRef } from "@t3tools/contracts/single-server";
import { Atom } from "effect/reactivity";
import { type AtomCommand, runAtomCommand } from "../../core/atomRuntime.ts";
import {
  createThreadVisitTracker as createTracker,
  type VisitedShell,
} from "../../core/threadVisits.ts";
import { claimThreadOpen, releaseThreadOpen } from "./thread-search.ts";
export interface ThreadVisitTrackerOptions {
  readonly threadShellAtom: (ref: ThreadRef) => Atom.Atom<VisitedShell | null>;
  readonly sessionGenerationAtom: Atom.Atom<number>;
  readonly visit: AtomCommand<
    { readonly threadId: ThreadId; readonly visitedAt: string; readonly opened?: boolean },
    unknown,
    unknown
  >;
  readonly markLocalVisit?: (ref: ThreadRef, visitedAt: string) => void;
  readonly viewingAtom?: Atom.Atom<boolean>;
}
export function createThreadVisitTracker(options: ThreadVisitTrackerOptions) {
  return createTracker<ThreadRef, ThreadId, VisitedShell>({
    key: (ref) => ref.threadId,
    ref: (threadId) => ({ threadId }),
    threadShellAtom: options.threadShellAtom,
    sessionGenerationAtom: () => options.sessionGenerationAtom,
    releaseOpen: (ref) => releaseThreadOpen(ref.threadId),
    claimOpen: (ref, now) => claimThreadOpen(ref.threadId, now),
    dispatch: (_ref, shell, visitedAt, opened, registry) =>
      runAtomCommand(
        registry,
        options.visit,
        { threadId: shell.id, visitedAt, ...(opened ? { opened: true } : {}) },
        { reportFailure: false },
      ),
    ...(options.markLocalVisit === undefined ? {} : { markLocalVisit: options.markLocalVisit }),
    ...(options.viewingAtom === undefined ? {} : { viewingAtom: options.viewingAtom }),
  });
}
