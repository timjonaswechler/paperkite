import { useAtomValue } from "@effect/atom-react";
import type { ThreadShell } from "@t3tools/client-runtime/single-server/state/models";
import { isOlderSettledThreadShell } from "@t3tools/contracts";
import type { ProjectId } from "@t3tools/contracts/single-server";
import { useEffect, useState } from "react";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { isListedSettledThread, type OlderSettledScope } from "./olderSettledThreads";
import { olderSettledThreads, threadFamilies } from "./threads";
export type { OlderSettledScope } from "./olderSettledThreads";

export function useOlderSettledShelf(input: {
  readonly projectIds: ReadonlyArray<ProjectId> | null;
  readonly expanded: boolean;
  readonly visibleCount: number;
}) {
  const scopeKey = JSON.stringify(input.projectIds === null ? null : [...input.projectIds].sort());
  const scope: OlderSettledScope = { projectIds: JSON.parse(scopeKey) };
  const [requested, setRequested] = useState({ scopeKey, pages: 0 });
  const pages = input.expanded && requested.scopeKey === scopeKey ? requested.pages : 0;
  const shelf = useAtomValue(olderSettledThreads.shelfAtom(scope, pages));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- retain requested page rows only while the settled shelf is expanded
  useEffect(() => {
    if (pages === 0) return;
    const scope = { projectIds: JSON.parse(scopeKey) };
    return threadFamilies.mountRows(
      appAtomRegistry,
      olderSettledThreads.rowsKey(scope, pages),
      olderSettledThreads.pageRowsAtom(scope, pages),
    );
  }, [scopeKey, pages]);
  return {
    older: shelf.older,
    pageState: shelf.pages,
    pages,
    visibleCount: input.expanded ? input.visibleCount : 0,
    grow: (pages: number) => setRequested({ scopeKey, pages }),
    isListed: (thread: ThreadShell) =>
      isListedSettledThread(
        thread.source,
        shelf.pages.status === "failed" ? null : shelf.pages.frontier,
      ),
    unloadedCount: (threads: ReadonlyArray<ThreadShell>) => {
      if (shelf.older === null) return 0;
      const ids = input.projectIds;
      const total =
        ids === null
          ? [...shelf.older.counts.values()].reduce((sum, count) => sum + count, 0)
          : ids.reduce((sum, id) => sum + (shelf.older!.counts.get(id) ?? 0), 0);
      const loaded = threads.filter(
        (thread) =>
          (ids === null || ids.includes(thread.projectId)) &&
          isOlderSettledThreadShell(thread.source, shelf.older!.beforeMs),
      ).length;
      return Math.max(0, total - loaded);
    },
    loading: pages > 0 && shelf.pages.status === "pending",
    failed: pages > 0 && shelf.pages.status === "failed",
    retry: () => olderSettledThreads.retryPages(appAtomRegistry, scope, pages),
  };
}
export function useOlderSettledShelfGrowth(
  shelf: ReturnType<typeof useOlderSettledShelf>,
  listed: ReadonlyArray<ThreadShell>,
) {
  const wanted =
    listed.length < shelf.visibleCount &&
    shelf.older !== null &&
    shelf.pageState.status === "ready" &&
    shelf.pageState.frontier !== null
      ? shelf.pages + 1
      : shelf.pages;
  const { pages, grow } = shelf;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks for one bounded page when loaded rows cannot fill the visible settled shelf
  useEffect(() => {
    if (wanted !== pages) grow(wanted);
  }, [wanted, pages, grow]);
}
export function readUnloadedThreadCount(
  members: ReadonlyArray<{ readonly id: ProjectId }>,
  threads: ReadonlyArray<ThreadShell>,
): number {
  const older = appAtomRegistry.get(olderSettledThreads.olderSettledAtom);
  if (older === null) return 0;
  const ids = new Set(members.map((member) => member.id));
  const total = [...ids].reduce((sum, id) => sum + (older.counts.get(id) ?? 0), 0);
  const loaded = threads.filter(
    (thread) =>
      ids.has(thread.projectId) && isOlderSettledThreadShell(thread.source, older.beforeMs),
  ).length;
  return Math.max(0, total - loaded);
}
