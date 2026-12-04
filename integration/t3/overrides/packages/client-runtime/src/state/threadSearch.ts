import { claimThreadOpenAtKey } from "../core/threadOpens.ts";
import {
  EnvironmentId,
  OrchestrationSearchThreadsInput,
  ProjectId,
  type OrchestrationThreadSearchMatch,
  type OrchestrationV2SearchThreadsInput,
  type OrchestrationV2SearchThreadsResult,
  type OrchestrationV2ThreadFamily,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { AsyncResult, Atom } from "effect/reactivity";
import { THREAD_OPEN_DEDUPE_MS, type ThreadSearchSubject } from "@t3tools/shared/paletteSearch";
import { threadSearchPullRequests } from "@t3tools/shared/threadPullRequests";

import type { EnvironmentThreadShell } from "./models.ts";
import {
  buildThreadSearchSubject,
  createThreadSearchSubjectCache,
  threadSearchRequest,
  visibleThreadSearch as visibleSearch,
} from "../core/threadSearch.ts";
export { nextShownOrder, type ShownOrder } from "../core/threadSearch.ts";

// When this client last sent an open per thread, by its own clock: a server
// timestamp would be off by any clock skew. The server merges opens closer
// together than THREAD_OPEN_DEDUPE_MS anyway, so skipping them saves a command
// and a broadcast while flipping between threads.
const sentThreadOpens = new Map<string, number>();
// When this client last opened each thread, sent or not, so recent threads
// follow quick switches the server merges.
const localThreadOpens = new Map<string, number>();
let localThreadOpensVersion = 0;
/**
 * Records that this client opened a thread, and says whether to send the open
 * to the server now.
 */
export function claimThreadOpen(environmentId: EnvironmentId, threadId: string, now: number) {
  const key = `${environmentId}:${threadId}`;
  localThreadOpensVersion += 1;
  return claimThreadOpenAtKey(sentThreadOpens, localThreadOpens, key, now, THREAD_OPEN_DEDUPE_MS);
}

export interface EnvironmentThreadSearchMatch extends OrchestrationThreadSearchMatch {
  readonly environmentId: EnvironmentId;
}

export interface ThreadSearchResultsState {
  readonly matches: ReadonlyArray<EnvironmentThreadSearchMatch>;
  readonly isLoading: boolean;
  /**
   * Every environment asked failed to answer, so an empty result says nothing about matches. One
   * environment failing beside another that answered still counts as an answer.
   */
  readonly failed: boolean;
  /** Rows of matching older settled threads, which shells that omit them do not hold. */
  readonly rows: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly read: OrchestrationV2ThreadFamily;
  }>;
}

/**
 * How a search reaches environments whose shells omit older settled threads (others ignore it):
 * the caller's project scope and its names for environments, which its own ranking matches, and
 * whether to skip message search.
 */
export const ThreadSearchScope = Schema.Struct({
  projectIds: Schema.optionalKey(Schema.Array(ProjectId)),
  environmentLabels: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  titlesOnly: Schema.optionalKey(Schema.Boolean),
});
export type ThreadSearchScope = typeof ThreadSearchScope.Type;

const ThreadSearchKey = Schema.fromJsonString(
  Schema.Union([
    Schema.Tuple([Schema.Array(EnvironmentId), OrchestrationSearchThreadsInput.fields.query]),
    Schema.Tuple([
      Schema.Array(EnvironmentId),
      OrchestrationSearchThreadsInput.fields.query,
      ThreadSearchScope,
    ]),
  ]),
);
const decodeThreadSearchKey = Schema.decodeUnknownOption(ThreadSearchKey);
const EMPTY_SEARCH_ROWS: ThreadSearchResultsState["rows"] = [];
const EMPTY_READS: ReadonlyArray<OrchestrationV2ThreadFamily> = [];

export function makeThreadSearchKey(
  environmentIds: ReadonlyArray<EnvironmentId>,
  query: string,
  scope: ThreadSearchScope = {},
): string {
  const sorted = [...environmentIds].sort((left, right) => left.localeCompare(right));
  return JSON.stringify(Object.keys(scope).length === 0 ? [sorted, query] : [sorted, query, scope]);
}

function parseThreadSearchKey(key: string) {
  return decodeThreadSearchKey(key);
}

export function threadSearchMatchKey(
  match: Pick<EnvironmentThreadSearchMatch, "environmentId" | "threadId">,
): string {
  return JSON.stringify([match.environmentId, match.threadId]);
}

/**
 * Message matches from every environment, plus, from environments whose shells omit older settled
 * threads (`olderSettledBefore` is set), the rows of the best older matches. Callers mount those
 * rows (`rows`) so their own ranking sees them, as it sees shell rows.
 */
export function createThreadSearchResultsAtomFamily<E>(options: {
  readonly getSearchAtom: (
    environmentId: EnvironmentId,
    input: OrchestrationV2SearchThreadsInput,
  ) => Atom.Atom<AsyncResult.AsyncResult<OrchestrationV2SearchThreadsResult, E>>;
  readonly olderSettledBefore?: (environmentId: EnvironmentId) => Atom.Atom<string | null>;
  readonly labelPrefix: string;
}) {
  const results = Atom.family((key: string) =>
    Atom.make((get): ThreadSearchResultsState => {
      const parsedKey = parseThreadSearchKey(key);
      if (Option.isNone(parsedKey)) {
        return { matches: [], isLoading: false, failed: false, rows: EMPTY_SEARCH_ROWS };
      }

      const [environmentIds, query, scope = {}] = parsedKey.value;
      const matches: EnvironmentThreadSearchMatch[] = [];
      const rows: Array<ThreadSearchResultsState["rows"][number]> = [];
      let isLoading = false;
      let asked = 0;
      let failures = 0;

      for (const environmentId of environmentIds) {
        const before = options.olderSettledBefore
          ? get(options.olderSettledBefore(environmentId))
          : null;
        const input = threadSearchRequest(query, scope, before);
        if (input === null) continue;
        const label = scope.environmentLabels?.[environmentId];
        const result = get(
          options.getSearchAtom(environmentId, {
            ...input,
            ...(before !== null && label !== undefined ? { environmentLabel: label } : {}),
          }),
        );
        isLoading ||= result.waiting;
        asked += 1;
        if (AsyncResult.isFailure(result)) failures += 1;
        const value = AsyncResult.getOrElse(result, () => null);
        if (value !== null) {
          matches.push(...value.matches.map((match) => ({ ...match, environmentId })));
          if (value.threads !== undefined && value.threads.length > 0) {
            rows.push({
              environmentId,
              read: { snapshotSequence: value.snapshotSequence ?? 0, threads: value.threads },
            });
          }
        }
      }

      return {
        matches,
        isLoading,
        failed: asked > 0 && failures === asked,
        rows: rows.length === 0 ? EMPTY_SEARCH_ROWS : rows,
      };
    }).pipe(Atom.withLabel(`${options.labelPrefix}:${key}`)),
  );
  const rowsAtom = Atom.family((rowsKey: string) => {
    const [key, environmentId] = JSON.parse(rowsKey) as [string, EnvironmentId];
    let previous = EMPTY_READS;
    return Atom.make((get) => {
      const next = get(results(key)).rows.flatMap((row) =>
        row.environmentId === environmentId ? [row.read] : [],
      );
      if (next.length === previous.length && next.every((read, index) => read === previous[index]))
        return previous;
      previous = next.length === 0 ? EMPTY_READS : next;
      return previous;
    }).pipe(Atom.withLabel(`${options.labelPrefix}-rows:${rowsKey}`));
  });
  return {
    results,
    /** One environment's older settled rows for a search key, for `mountRows`. */
    rows: (key: string, environmentId: EnvironmentId) =>
      rowsAtom(JSON.stringify([key, environmentId])),
  };
}

export type ThreadSearchShell = Pick<
  EnvironmentThreadShell,
  | "environmentId"
  | "id"
  | "title"
  | "branch"
  | "createdAt"
  | "updatedAt"
  | "latestUserMessageAt"
  | "latestUserAuthoredMessageAt"
  | "opens"
> &
  Partial<Pick<EnvironmentThreadShell, "pullRequests" | "linkedPullRequest" | "branchPullRequest">>;

const cachedSubject = createThreadSearchSubjectCache<
  ThreadSearchShell,
  {
    readonly projectTitle: string | null | undefined;
    readonly environmentLabel: string | null | undefined;
  },
  ThreadSearchSubject
>({
  build: (thread, context) => ({
    ...buildThreadSearchSubject(
      thread,
      context.projectTitle,
      localThreadOpens.get(`${thread.environmentId}:${thread.id}`) ?? 0,
    ),
    branch: thread.branch,
    environmentLabel: context.environmentLabel ?? null,
    pullRequests: threadSearchPullRequests(thread),
  }),
  sameContext: (left, right) =>
    left.projectTitle === right.projectTitle && left.environmentLabel === right.environmentLabel,
  opensVersion: () => localThreadOpensVersion,
});
export function threadSearchSubject(
  thread: ThreadSearchShell,
  projectTitle: string | null | undefined,
  environmentLabel?: string | null,
): ThreadSearchSubject {
  return cachedSubject(thread, { projectTitle, environmentLabel });
}

export interface SettledThreadSearch {
  readonly query: string;
  readonly matches: ReadonlyArray<EnvironmentThreadSearchMatch>;
}

/**
 * What a search box shows for `query`: its own results once they arrive
 * (`ready`), else the previous results if `query` refines or widens their
 * query, so result rows do not blink out and back on every keystroke.
 * Results for an unrelated query clear.
 */
export function visibleThreadSearch(
  query: string,
  ready: SettledThreadSearch | null,
  previous: SettledThreadSearch | null,
): SettledThreadSearch {
  return visibleSearch(query, ready, previous);
}
