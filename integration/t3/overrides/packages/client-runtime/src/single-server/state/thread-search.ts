import { THREAD_OPEN_DEDUPE_MS } from "@t3tools/shared/paletteSearch";
import {
  OrchestrationSearchThreadsInput,
  ProjectId,
  type ThreadId,
  type OrchestrationThreadSearchMatch,
} from "@t3tools/contracts";
import type {
  OrchestrationV2SearchThreadsInput,
  OrchestrationV2SearchThreadsResult,
  OrchestrationV2ThreadFamily,
} from "@t3tools/contracts/single-server";

import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { AsyncResult, Atom } from "effect/reactivity";

import {
  buildThreadSearchSubject,
  createThreadSearchSubjectCache,
  threadSearchRequest,
  visibleThreadSearch as visibleSearch,
  type SearchSubject,
} from "../../core/threadSearch.ts";
import type { ThreadShell } from "../../core/models.ts";
export { nextShownOrder, type ShownOrder } from "../../core/threadSearch.ts";

let activeThread: { id: ThreadId; at: number } | null = null;
const local = new Map<ThreadId, number>();
let localOpensVersion = 0;
// A palette pick and its mount share one open. Only the server deduplicates
// search frequency across tabs. Returning after leaving is a new open.
export const claimThreadOpen = (threadId: ThreadId, now: number) => {
  if (now > (local.get(threadId) ?? Number.NEGATIVE_INFINITY)) {
    local.set(threadId, now);
    localOpensVersion += 1;
  }
  if (activeThread?.id === threadId && now - activeThread.at < THREAD_OPEN_DEDUPE_MS) return false;
  activeThread = { id: threadId, at: now };
  return true;
};
export function releaseThreadOpen(threadId: ThreadId) {
  if (activeThread?.id === threadId) activeThread = null;
}
export const localThreadOpenedAt = (threadId: ThreadId) => local.get(threadId);

export type ThreadSearchMatch = OrchestrationThreadSearchMatch;
export interface ThreadSearchResultsState {
  readonly matches: readonly ThreadSearchMatch[];
  readonly isLoading: boolean;
  readonly failed: boolean;
  readonly rows: readonly OrchestrationV2ThreadFamily[];
}
export const ThreadSearchScope = Schema.Struct({
  projectIds: Schema.optionalKey(Schema.Array(ProjectId)),
  titlesOnly: Schema.optionalKey(Schema.Boolean),
});
export type ThreadSearchScope = typeof ThreadSearchScope.Type;
const ThreadSearchKey = Schema.fromJsonString(
  Schema.Union([
    Schema.Tuple([OrchestrationSearchThreadsInput.fields.query]),
    Schema.Tuple([OrchestrationSearchThreadsInput.fields.query, ThreadSearchScope]),
  ]),
);
const decodeThreadSearchKey = Schema.decodeUnknownOption(ThreadSearchKey);
const EMPTY_SEARCH_ROWS: ThreadSearchResultsState["rows"] = [];

export function makeThreadSearchKey(query: string, scope: ThreadSearchScope = {}): string {
  return JSON.stringify(Object.keys(scope).length === 0 ? [query] : [query, scope]);
}
export function threadSearchMatchKey(match: Pick<ThreadSearchMatch, "threadId">): ThreadId {
  return match.threadId;
}

export function createThreadSearchResultsAtomFamily<E>(options: {
  readonly getSearchAtom: (
    input: OrchestrationV2SearchThreadsInput,
  ) => Atom.Atom<AsyncResult.AsyncResult<OrchestrationV2SearchThreadsResult, E>>;
  readonly olderSettledBefore?: Atom.Atom<string | null>;
  readonly labelPrefix: string;
}) {
  const results = Atom.family((key: string) =>
    Atom.make((get): ThreadSearchResultsState => {
      const parsed = decodeThreadSearchKey(key);
      if (Option.isNone(parsed))
        return { matches: [], isLoading: false, failed: false, rows: EMPTY_SEARCH_ROWS };
      const [query, scope = {}] = parsed.value;
      const before = options.olderSettledBefore ? get(options.olderSettledBefore) : null;
      const input = threadSearchRequest(query, scope, before);
      if (input === null)
        return { matches: [], isLoading: false, failed: false, rows: EMPTY_SEARCH_ROWS };
      const result = get(options.getSearchAtom(input));
      const value = AsyncResult.getOrElse(result, () => null);
      return {
        matches: value?.matches ?? [],
        isLoading: result.waiting,
        failed: AsyncResult.isFailure(result),
        rows: value?.threads?.length
          ? [{ snapshotSequence: value.snapshotSequence ?? 0, threads: value.threads }]
          : EMPTY_SEARCH_ROWS,
      };
    }).pipe(Atom.withLabel(`${options.labelPrefix}:${key}`)),
  );
  const rows = Atom.family((key: string) => {
    let previous = EMPTY_SEARCH_ROWS;
    return Atom.make((get) => {
      const next = get(results(key)).rows;
      if (next.length === previous.length && next.every((read, index) => read === previous[index]))
        return previous;
      previous = next.length === 0 ? EMPTY_SEARCH_ROWS : next;
      return previous;
    }).pipe(Atom.withLabel(`${options.labelPrefix}-rows:${key}`));
  });
  return { results, rows };
}

export type ThreadSearchShell = Pick<
  ThreadShell,
  | "id"
  | "title"
  | "createdAt"
  | "updatedAt"
  | "latestUserMessageAt"
  | "latestUserAuthoredMessageAt"
  | "opens"
>;
export type ThreadSearchSubject = SearchSubject;
const cachedSubject = createThreadSearchSubjectCache<
  ThreadSearchShell,
  string | null | undefined,
  ThreadSearchSubject
>({
  build: (thread, projectTitle) =>
    buildThreadSearchSubject(thread, projectTitle, localThreadOpenedAt(thread.id) ?? 0),
  sameContext: (left, right) => left === right,
  opensVersion: () => localOpensVersion,
});
export function threadSearchSubject(
  thread: ThreadSearchShell,
  projectTitle: string | null | undefined,
): ThreadSearchSubject {
  return cachedSubject(thread, projectTitle);
}
export interface SettledThreadSearch {
  readonly query: string;
  readonly matches: readonly ThreadSearchMatch[];
}
export function visibleThreadSearch(
  query: string,
  ready: SettledThreadSearch | null,
  previous: SettledThreadSearch | null,
): SettledThreadSearch {
  return visibleSearch(query, ready, previous);
}
