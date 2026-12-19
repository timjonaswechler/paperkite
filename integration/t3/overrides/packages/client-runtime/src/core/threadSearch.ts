import type {
  ProjectId,
  OrchestrationV2SearchThreadsInput,
  OrchestrationV2ThreadOpens,
} from "@t3tools/contracts";
import {
  foldSearchQuery,
  messageSearchTokens,
  type ThreadSearchSubject,
} from "@t3tools/shared/paletteSearch";
import { getThreadSortTimestamp, type ThreadSortInput } from "./threadSort.ts";

export interface ThreadSearchScope {
  readonly projectIds?: readonly ProjectId[] | undefined;
  readonly titlesOnly?: boolean | undefined;
}
export type ThreadSearchRequest = Pick<
  OrchestrationV2SearchThreadsInput,
  "query" | "projectIds" | "titlesOnly" | "olderSettledBefore"
>;
export function threadSearchRequest(
  query: string,
  scope: ThreadSearchScope,
  before: string | null,
): ThreadSearchRequest | null {
  const searchMessages = scope.titlesOnly !== true && messageSearchTokens(query).long.length > 0;
  if (!searchMessages && before === null) return null;
  return {
    query,
    ...(before === null
      ? {}
      : {
          olderSettledBefore: before,
          ...(scope.projectIds === undefined ? {} : { projectIds: scope.projectIds }),
          ...(searchMessages ? {} : { titlesOnly: true }),
        }),
  };
}
export interface ThreadSearchShell extends ThreadSortInput {
  readonly id: string;
  readonly title: string;
  readonly opens?: OrchestrationV2ThreadOpens | null | undefined;
}
export type SearchSubject = Pick<
  ThreadSearchSubject,
  "id" | "title" | "projectTitle" | "activityAt" | "opens"
>;
export function buildThreadSearchSubject(
  thread: ThreadSearchShell,
  projectTitle: string | null | undefined,
  localOpenedAt = 0,
): SearchSubject {
  const activityAt = getThreadSortTimestamp(thread, "updated_at");
  return {
    id: thread.id,
    title: thread.title,
    projectTitle: projectTitle ?? null,
    activityAt: Number.isFinite(activityAt) ? activityAt : null,
    opens:
      localOpenedAt > (thread.opens?.openedAt ?? 0)
        ? {
            score: 1,
            picks: [],
            ...thread.opens,
            ...(thread.opens && thread.opens.scoredAt === undefined
              ? { scoredAt: thread.opens.openedAt }
              : {}),
            openedAt: localOpenedAt,
          }
        : (thread.opens ?? null),
  };
}
export function createThreadSearchSubjectCache<Thread extends object, Context, Subject>(options: {
  readonly build: (thread: Thread, context: Context) => Subject;
  readonly sameContext: (left: Context, right: Context) => boolean;
  readonly opensVersion: () => number;
}) {
  const cache = new WeakMap<Thread, { context: Context; version: number; subject: Subject }>();
  return (thread: Thread, context: Context): Subject => {
    const previous = cache.get(thread);
    const version = options.opensVersion();
    if (previous && previous.version === version && options.sameContext(previous.context, context))
      return previous.subject;
    const subject = options.build(thread, context);
    cache.set(thread, { context, version, subject });
    return subject;
  };
}

/** Message result keys in the order a search box last showed them for `query`. */
export interface ShownOrder {
  readonly query: string;
  readonly keys: ReadonlyArray<string>;
  /** How many of `keys` are on screen; only those hold their places. */
  readonly shown: number;
}

// Rows past the limit a slower environment's best matches may take.
const LATE_ROOM = 3;

/**
 * Keep shown rows in place so late results cannot move the pointer or keyboard target.
 * Allow up to LATE_ROOM extra rows so late best matches remain visible.
 * Reuse `previous` when unchanged to avoid a React state update.
 */
export function nextShownOrder(
  previous: ShownOrder | null,
  query: string,
  ranked: ReadonlyArray<string>,
  limit: number,
): ShownOrder {
  if (previous?.query !== query) {
    return { query, keys: ranked, shown: Math.min(limit, ranked.length) };
  }
  const listed = new Set(ranked);
  const kept = previous.keys.slice(0, previous.shown).filter((key) => listed.has(key));
  const held = new Set(kept);
  const seen = new Set(previous.keys);
  const rest = ranked.filter((key) => !held.has(key));
  const arrived = rest.filter((key) => !seen.has(key)).length;
  const keys = [...kept, ...rest];
  const shown = Math.min(
    keys.length,
    limit + LATE_ROOM,
    Math.max(limit, kept.length + Math.min(arrived, LATE_ROOM)),
  );
  const unchanged =
    shown === previous.shown &&
    keys.length === previous.keys.length &&
    keys.every((key, index) => key === previous.keys[index]);
  return unchanged ? previous : { query, keys, shown };
}

export interface SettledSearch<Match> {
  readonly query: string;
  readonly matches: readonly Match[];
}

export function visibleThreadSearch<Match>(
  query: string,
  ready: SettledSearch<Match> | null,
  previous: SettledSearch<Match> | null,
): SettledSearch<Match> {
  if (ready !== null) return ready;
  const current = foldSearchQuery(query);
  const before = foldSearchQuery(previous?.query ?? "");
  return previous !== null &&
    current.length > 0 &&
    before.length > 0 &&
    (current.startsWith(before) || before.startsWith(current))
    ? previous
    : { query: "", matches: [] };
}
