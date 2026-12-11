import { useAtomValue } from "@effect/atom-react";
import type {
  OrchestrationV2ArchivedShellSnapshot,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/single-server";
import { AsyncResult, Atom } from "effect/reactivity";

import { appAtomRegistry } from "../rpc/atomRegistry";
import { orchestration } from "../state/orchestration";
import { serverSettingsAtom } from "../state/server";
import { visibilityParentKey } from "../state/threadShells";
import { threadShells } from "../state/threads";
import { msg } from "gt-react";
import { m } from "~/i18n/messages";

type FilterableThread = Pick<
  OrchestrationV2ThreadShell,
  "id" | "lineage" | "tags" | "delegatedFrom"
>;

export function visibleArchivedThreads<A extends FilterableThread>(input: {
  readonly threads: readonly A[];
  readonly hiddenTags: readonly string[] | null;
  readonly hiddenLiveThreadIds: ReadonlySet<string>;
  readonly liveThreadIds: ReadonlySet<string>;
}): readonly A[] {
  if (input.hiddenTags === null && input.hiddenLiveThreadIds.size === 0) return input.threads;
  const byId = new Map<string, A>(input.threads.map((thread) => [thread.id, thread]));
  const visited = new Map<string, boolean>();
  const hidden = (id: string): boolean => {
    if (input.hiddenLiveThreadIds.has(id)) return true;
    const known = visited.get(id);
    if (known !== undefined) return known;
    const thread = byId.get(id);
    if (!thread) return false;
    const parent = visibilityParentKey(thread);
    visited.set(id, false);
    const result =
      parent !== null
        ? byId.has(parent) || input.hiddenLiveThreadIds.has(parent)
          ? hidden(parent)
          : !input.liveThreadIds.has(parent) && input.hiddenTags !== null
        : input.hiddenTags?.some((tag) => thread.tags?.includes(tag)) === true;
    visited.set(id, result);
    return result;
  };
  return input.threads.filter((thread) => !hidden(thread.id));
}

const archivedSnapshotQuery = orchestration.archivedShellSnapshot({});
const archivedSnapshotAtom = Atom.make(
  (
    get,
  ): {
    readonly snapshot: OrchestrationV2ArchivedShellSnapshot | null;
    readonly error: string | null;
    readonly isLoading: boolean;
  } => {
    const result = get(archivedSnapshotQuery);
    const snapshot = AsyncResult.getOrElse(result, () => null);
    const settings = get(serverSettingsAtom);
    const hiddenTags = settings.hideTaggedThreads ? settings.hiddenThreadTags : null;
    const threads =
      snapshot === null
        ? null
        : visibleArchivedThreads({
            threads: snapshot.threads,
            hiddenTags,
            hiddenLiveThreadIds: get(threadShells.hiddenThreadKeysAtom),
            liveThreadIds: new Set(get(threadShells.threadRefsAtom).map((ref) => ref.threadId)),
          });
    return {
      snapshot:
        snapshot === null || threads === null
          ? null
          : threads === snapshot.threads
            ? snapshot
            : { ...snapshot, threads },
      error: result._tag === "Failure" ? m(msg("Failed to load archived threads.")) : null,
      isLoading: result.waiting,
    };
  },
).pipe(Atom.withLabel("web:archived-thread-snapshot"));

export function refreshArchivedThreads(): void {
  appAtomRegistry.refresh(archivedSnapshotQuery);
}

export function useArchivedThreadSnapshot() {
  return { ...useAtomValue(archivedSnapshotAtom), refresh: refreshArchivedThreads };
}
