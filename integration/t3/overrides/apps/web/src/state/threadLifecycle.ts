import type {
  OrchestrationV2ShellSnapshot,
  OrchestrationV2ThreadShell,
  ThreadId,
} from "@t3tools/contracts/single-server";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { Atom } from "effect/reactivity";

import type { AtomCommand } from "@t3tools/client-runtime/single-server/state/runtime";

interface PendingThreadUpdate {
  readonly threadId: ThreadId;
  readonly apply: (thread: OrchestrationV2ThreadShell) => OrchestrationV2ThreadShell;
  sequence?: number;
}

export function createOptimisticThreadLifecycle(
  sourceSnapshotAtom: Atom.Atom<OrchestrationV2ShellSnapshot | null>,
) {
  const pendingAtom = Atom.make<ReadonlyArray<PendingThreadUpdate>>([]).pipe(Atom.keepAlive);
  const snapshotAtom = Atom.make((get) => {
    const snapshot = get(sourceSnapshotAtom);
    const pending = get(pendingAtom);
    if (snapshot === null || pending.length === 0) return snapshot;
    const byThread = new Map<ThreadId, PendingThreadUpdate[]>();
    for (const update of pending) {
      if (update.sequence !== undefined && update.sequence <= snapshot.snapshotSequence) continue;
      const updates = byThread.get(update.threadId) ?? [];
      updates.push(update);
      byThread.set(update.threadId, updates);
    }
    if (byThread.size === 0) return snapshot;
    return {
      ...snapshot,
      threads: snapshot.threads.map((thread) =>
        (byThread.get(thread.id) ?? []).reduce((current, update) => update.apply(current), thread),
      ),
    };
  });

  // Until the durable snapshot catches up, an older pending update can still replace what shows.
  const pendingThreadIdsAtom = Atom.make(
    (get): ReadonlySet<ThreadId> => new Set(get(pendingAtom).map((update) => update.threadId)),
  );

  function wrap<Input extends { readonly threadId: ThreadId }, E>(
    command: AtomCommand<Input, { readonly sequence: number }, E> & {
      readonly permissionAtom: (input?: Input) => Atom.Atom<boolean>;
    },
    apply: (
      thread: OrchestrationV2ThreadShell,
      input: Input,
      now: DateTime.Utc,
      accepted: boolean,
    ) => OrchestrationV2ThreadShell,
  ): typeof command {
    return {
      ...command,
      run: (registry, target) =>
        Effect.suspend(() => {
          const now = DateTime.nowUnsafe();
          const pending = pendingAtom;
          const source = sourceSnapshotAtom;
          const update: PendingThreadUpdate = {
            threadId: target.threadId,
            apply: (thread) => apply(thread, target, now, update.sequence !== undefined),
          };
          const remove = () =>
            registry.update(pending, (current) => current.filter((item) => item !== update));
          // Stays applied after the reply until a snapshot at or past its sequence replaces it.
          const confirm = (sequence: number) => {
            update.sequence = sequence;
            registry.update(pending, (current) => [...current]);
            const reconcile = (snapshot: OrchestrationV2ShellSnapshot | null) => {
              if (snapshot === null || snapshot.snapshotSequence >= sequence) {
                remove();
                unsubscribe();
              }
            };
            const unsubscribe = registry.subscribe(source, reconcile);
            reconcile(registry.get(source));
          };
          registry.update(pending, (current) => [...current, update]);
          return command
            .run(registry, target)
            .pipe(
              Effect.onExit((exit) =>
                Effect.sync(() => (Exit.isSuccess(exit) ? confirm(exit.value.sequence) : remove())),
              ),
            );
        }),
    };
  }

  return { snapshotAtom, pendingThreadIdsAtom, wrap };
}
