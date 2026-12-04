import type { ProjectionData } from "./projectionData.ts";
import type {
  OrchestrationV2ThreadFamily as NativeOrchestrationV2ThreadFamily,
  OrchestrationV2ThreadShell as NativeOrchestrationV2ThreadShell,
  ThreadId as NativeThreadId,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import { AsyncResult, Atom, type AtomRegistry } from "effect/reactivity";
import { arrayElementsEqual } from "./array.ts";
import { selectQueryData } from "./atomRuntime.ts";
import type { ShellState, ShellSnapshot } from "./shellRuntime.ts";

type Family<Snapshot extends ShellSnapshot> = Omit<OrchestrationV2ThreadFamily, "threads"> & {
  readonly threads: Snapshot["threads"];
};
interface MountedRows<Snapshot extends ShellSnapshot> {
  readonly rows: Atom.Atom<ReadonlyArray<Family<Snapshot>>>;
  readonly count: number;
}

// Generation 0 is the cached shell from before this session's first authoritative snapshot. A read
// for it would be thrown away once that snapshot lands, so it waits instead.
const AWAITING_AUTHORITATIVE_SHELL = AsyncResult.initial<never, never>(true);

/** Whether a family read can decide anything yet. Only a settled read can prove a thread is gone. */
export type ThreadFamilyRead = "pending" | "failed" | "settled";

export function threadFamilyRead(
  result: AsyncResult.AsyncResult<OrchestrationV2ThreadFamily, unknown>,
): ThreadFamilyRead {
  // A failure whose retry is in flight is pending, so callers do not restart that retry.
  if (result.waiting) return "pending";
  if (AsyncResult.isFailure(result)) return "failed";
  return AsyncResult.isSuccess(result) ? "settled" : "pending";
}

/**
 * Family rows the shell does not have. A shell row is at least as new as any family copy, since
 * shell deltas carry every change; a family copy read before the shell removed that thread is
 * stale.
 */
export function threadFamilyRowsMissingFromShell<Thread extends OrchestrationV2ThreadShell>(input: {
  readonly shellThreads: ReadonlyArray<Thread>;
  readonly families: ReadonlyArray<{
    readonly snapshotSequence: number;
    readonly threads: ReadonlyArray<Thread>;
  }>;
  readonly removedAt: ReadonlyMap<ThreadId, number>;
}): ReadonlyArray<Thread> {
  const present = new Set<ThreadId>(input.shellThreads.map((thread) => thread.id));
  const missing: Thread[] = [];
  for (const family of input.families) {
    for (const thread of family.threads) {
      if (present.has(thread.id)) continue;
      if ((input.removedAt.get(thread.id) ?? -1) > family.snapshotSequence) continue;
      present.add(thread.id);
      missing.push(thread);
    }
  }
  return missing;
}

export function createThreadFamilyCore<Snapshot extends ShellSnapshot, E>(input: {
  readonly shellStateValueAtom: Atom.Atom<ShellState<Snapshot> | null>;
  readonly readFamily: (
    threadId: ThreadId,
    generation: number,
  ) => Atom.Atom<AsyncResult.AsyncResult<Family<Snapshot>, E>>;
}) {
  const EMPTY_READS: ReadonlyArray<Family<Snapshot>> = [];
  const EMPTY_MOUNTS: ReadonlyMap<string, MountedRows<Snapshot>> = new Map();
  const generationAtom = Atom.make((get) => get(input.shellStateValueAtom)?.generation ?? 0);
  const familyAtom = Atom.family((threadId: ThreadId) => {
    return Atom.make((get) => {
      const generation = get(generationAtom);
      return generation === 0
        ? AWAITING_AUTHORITATIVE_SHELL
        : get(input.readFamily(threadId, generation));
    }).pipe(Atom.withLabel(`thread-family:${threadId}`));
  });
  /** Reads the current generation's family again, so a failed read does not last the session. */
  const refresh = (registry: AtomRegistry.AtomRegistry, threadId: ThreadId) => {
    const generation = registry.get(generationAtom);
    if (generation !== 0) registry.refresh(input.readFamily(threadId, generation));
  };

  const mountsAtom = Atom.make(EMPTY_MOUNTS).pipe(
    Atom.keepAlive,
    Atom.withLabel("thread-family-mounts"),
  );

  const familyRowsAtom = Atom.family((key: ThreadId) =>
    Atom.make((get): ReadonlyArray<Family<Snapshot>> => {
      const family = selectQueryData(get(familyAtom(key)));
      return family === null ? EMPTY_READS : [family];
    }).pipe(Atom.withLabel(`environment-thread-family-rows:${key}`)),
  );

  /**
   * Merges `rows` behind the shell rows until the returned release runs. Reads read under `key`
   * share one entry; each read's `snapshotSequence` decides which removals drop its rows.
   */
  const mountRows = (
    registry: AtomRegistry.AtomRegistry,
    key: string,
    rows: Atom.Atom<ReadonlyArray<Family<Snapshot>>>,
  ): (() => void) => {
    const atom = mountsAtom;
    const mounts = registry.get(atom);
    const entry = mounts.get(key);
    registry.set(
      atom,
      new Map(mounts).set(key, { rows: entry?.rows ?? rows, count: (entry?.count ?? 0) + 1 }),
    );
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = new Map(registry.get(atom));
      const entry = next.get(key);
      if (entry !== undefined && entry.count > 1)
        next.set(key, { ...entry, count: entry.count - 1 });
      else next.delete(key);
      registry.set(atom, next);
    };
  };

  /** Keeps a thread's family in the merged rows until the returned release runs. */
  const mount = (registry: AtomRegistry.AtomRegistry, threadId: ThreadId): (() => void) => {
    const key = threadId;
    const release = mountRows(registry, `family:${key}`, familyRowsAtom(key));
    // Mounting again after a failure retries instead of keeping the failure until reconnect.
    if (threadFamilyRead(registry.get(familyAtom(key))) === "failed") {
      refresh(registry, threadId);
    }
    return release;
  };

  const snapshotAtom = (() => {
    let previous: {
      readonly snapshot: Snapshot;
      readonly removedAt: ReadonlyMap<ThreadId, number>;
      readonly families: ReadonlyArray<Family<Snapshot>>;
      readonly merged: Snapshot;
    } | null = null;
    return Atom.make((get): Snapshot | null => {
      const state = get(input.shellStateValueAtom);
      const snapshot = state === null ? null : Option.getOrNull(state.snapshot);
      const mounts = get(mountsAtom);
      if (snapshot === null || state === null || mounts.size === 0) return snapshot;
      // A read from before the latest authoritative snapshot can hold threads removed before it,
      // and that snapshot cleared those removals; such reads (a cached search) wait for new ones.
      const cut = snapshot.olderSettled?.asOfSequence ?? 0;
      const families = [...mounts.values()].flatMap(({ rows }) =>
        get(rows).filter((read) => read.snapshotSequence >= cut),
      );
      // Most shell updates move only the cursor. With the same rows, removals and families, keep
      // the merged rows so thread lists skip their rebuild.
      const unchanged =
        previous !== null &&
        previous.snapshot.threads === snapshot.threads &&
        previous.removedAt === state.removedAt &&
        arrayElementsEqual(previous.families, families);
      if (unchanged && previous !== null && previous.snapshot === snapshot) return previous.merged;
      let merged: Snapshot;
      if (unchanged && previous !== null) {
        merged =
          previous.merged === previous.snapshot
            ? snapshot
            : { ...snapshot, threads: previous.merged.threads };
      } else {
        const extras = threadFamilyRowsMissingFromShell({
          shellThreads: snapshot.threads,
          removedAt: state.removedAt,
          families,
        });
        merged =
          extras.length === 0
            ? snapshot
            : { ...snapshot, threads: [...snapshot.threads, ...extras] };
      }
      previous = { snapshot, removedAt: state.removedAt, families, merged };
      return merged;
    }).pipe(Atom.withLabel("snapshot-with-families"));
  })();

  return {
    /** The shell snapshot plus the rows of every mounted family. */
    snapshotAtom,
    /** The current generation's family read, for decisions that need a settled answer. */
    familyAtom,
    mount,
    mountRows,
    refresh,
  };
}

type OrchestrationV2ThreadFamily = ProjectionData<NativeOrchestrationV2ThreadFamily>;
type OrchestrationV2ThreadShell = ProjectionData<NativeOrchestrationV2ThreadShell>;
type ThreadId = ProjectionData<NativeThreadId>;
