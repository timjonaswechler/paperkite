import { useAtomValue } from "@effect/atom-react";
import {
  PROJECT_SEARCH_CONTENTS_QUERY_MAX_LENGTH,
  ProjectSearchContentsError,
  THREAD_SEARCH_QUERY_MAX_LENGTH,
  type OrchestrationV2GetTurnItemResult,
  type OrchestrationV2SearchThreadsInput,
  type OrchestrationV2SearchThreadsResult,
  type ProjectContentMatch,
  type ProjectEntry,
  type ProjectEntryKind,
  type ProjectId,
  type ThreadId,
  type TurnItemId,
} from "@t3tools/contracts/single-server";
import { messageSearchTokens } from "@t3tools/shared/paletteSearch";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { AsyncResult, Atom } from "effect/reactivity";
import { msg } from "gt-react";
import { useEffect, useState } from "react";
import { m, type MessageResolver } from "../i18n/messages";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useFilesystemReadAccess } from "./filesystem";
import { orchestration } from "./orchestration";
import { projectCommands, projectContentSearch } from "./projects";
import { useServerQuery } from "./query";
import { serverShell } from "./shell";
import { olderSettledThreads, threadFamilies } from "./threads";

export function useDebouncedValue<A>(value: A, delayMs: number): A {
  const [debounced, setDebounced] = useState(value);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the input after the debounce timer
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
export interface ThreadSearchScope {
  readonly projectIds?: ReadonlyArray<ProjectId>;
  readonly titlesOnly?: boolean;
}
const emptySearch = Atom.make(AsyncResult.initial<OrchestrationV2SearchThreadsResult>());
const searchQuery = (input: OrchestrationV2SearchThreadsInput) =>
  input.olderSettledBefore === undefined
    ? orchestration.threadSearch(input)
    : olderSettledThreads.searchAtom(input);
const searchRows = Atom.family((key: string) =>
  Atom.make((get) => {
    const result = AsyncResult.getOrElse(get(searchQuery(JSON.parse(key))), () => null);
    return result?.threads?.length
      ? [{ snapshotSequence: result.snapshotSequence ?? 0, threads: result.threads }]
      : [];
  }),
);
export function useThreadSearch(query: string, scope: ThreadSearchScope = {}) {
  const normalized = query.trim().slice(0, THREAD_SEARCH_QUERY_MAX_LENGTH).trim();
  const debounced = useDebouncedValue(normalized, 120);
  const older = useAtomValue(
    serverShell.stateValueAtom,
    (state) => Option.getOrNull(state.snapshot)?.olderSettled?.before ?? null,
  );
  const searchMessages =
    scope.titlesOnly !== true && messageSearchTokens(normalized).long.length > 0;
  const canSearch = searchMessages || (older !== null && normalized.length >= 2);
  const key =
    canSearch && normalized === debounced
      ? JSON.stringify({
          query: debounced,
          ...(older === null ? {} : { olderSettledBefore: older }),
          ...(scope.projectIds === undefined ? {} : { projectIds: scope.projectIds }),
          ...(searchMessages ? {} : { titlesOnly: true }),
        })
      : null;
  const result = useAtomValue(key === null ? emptySearch : searchQuery(JSON.parse(key)));
  const answer = AsyncResult.getOrElse(result, () => null);
  const ready =
    answer === null || key === null ? null : { query: debounced, matches: answer.matches, key };
  const [previous, setPrevious] = useState<typeof ready>(null);
  if (ready !== null && previous?.matches !== ready.matches) setPrevious(ready);
  const kept =
    ready ?? (previous !== null && normalized.startsWith(previous.query) ? previous : null);
  const shown = canSearch ? kept : null;
  const shownKey = shown?.key ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps shown search rows in the partial shell until replaced
  useEffect(
    () =>
      shownKey === null
        ? undefined
        : threadFamilies.mountRows(appAtomRegistry, `search:${shownKey}`, searchRows(shownKey)),
    [shownKey],
  );
  return {
    matches: shown?.matches ?? [],
    query: shown?.query ?? "",
    isPending: canSearch && (normalized !== debounced || result.waiting),
    failed: key !== null && !result.waiting && result._tag === "Failure",
  };
}
export interface ComposerPathSearchTarget {
  readonly cwd: string | null;
  readonly query: string | null;
}
type ProjectPathSearchTarget = ComposerPathSearchTarget & {
  readonly kind?: ProjectEntryKind;
  readonly imageOnly?: boolean;
};
const EMPTY_ENTRIES: ReadonlyArray<ProjectEntry> = [];
export function useProjectPathSearch(
  target: ProjectPathSearchTarget,
  limit: number,
  options?: { readonly allowEmptyQuery?: boolean },
  resolve: MessageResolver = m,
) {
  const normalized = { ...target, query: target.query === null ? null : target.query.trim() };
  const debounced = useDebouncedValue(normalized, 120);
  const access = useFilesystemReadAccess(resolve);
  const input =
    debounced.cwd !== null &&
    debounced.query !== null &&
    (options?.allowEmptyQuery === true || debounced.query.length > 0)
      ? {
          cwd: debounced.cwd,
          query: debounced.query.slice(0, 256).replace(/[\uD800-\uDBFF]$/, ""),
          limit,
          ...(debounced.kind ? { kind: debounced.kind } : {}),
          ...(debounced.imageOnly ? { imageOnly: true } : {}),
        }
      : null;
  const result = useServerQuery(
    access.canReadFiles && input !== null ? projectCommands.searchEntries(input) : null,
    resolve,
  );
  return {
    entries: result.data?.entries ?? EMPTY_ENTRIES,
    error:
      input === null || access.isPending ? null : access.canReadFiles ? result.error : access.error,
    isPending:
      JSON.stringify(normalized) !== JSON.stringify(debounced) ||
      (input !== null && (access.isPending || result.isPending)),
    searchedTarget: debounced,
    searchedQuery: debounced.query ?? "",
    truncated: result.data?.truncated ?? false,
    refresh: result.refresh,
  };
}
export function useComposerPathSearch(
  target: ComposerPathSearchTarget,
  resolve: MessageResolver = m,
) {
  return useProjectPathSearch(target, 80, { allowEmptyQuery: true }, resolve);
}
interface ProjectContentSearchTarget {
  readonly cwd: string | null;
  readonly query: string;
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  readonly useRegex: boolean;
}
const isSearchError = Schema.is(ProjectSearchContentsError);
const EMPTY_MATCHES: ReadonlyArray<ProjectContentMatch> = [];
export function useProjectContentSearch(
  target: ProjectContentSearchTarget,
  resolve: MessageResolver = m,
) {
  const access = useFilesystemReadAccess(resolve);
  const query = target.query;
  const debounced = useDebouncedValue(query, 120);
  const hasQuery = query.trim().length > 0;
  const tooLong = query.length > PROJECT_SEARCH_CONTENTS_QUERY_MAX_LENGTH;
  const canReadFiles = target.cwd !== null && access.canReadFiles;
  const result = useServerQuery(
    canReadFiles &&
      target.cwd !== null &&
      hasQuery &&
      !tooLong &&
      debounced.trim().length > 0 &&
      debounced.length <= PROJECT_SEARCH_CONTENTS_QUERY_MAX_LENGTH
      ? projectContentSearch({ ...target, cwd: target.cwd, query: debounced, limit: 500 })
      : null,
    resolve,
  );
  const scanTimedOut =
    !result.isPending &&
    isSearchError(result.failure) &&
    result.failure.failure === "search_index_scan_timed_out";
  const { refresh } = result;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a retry is needed after the server's background first index scan timed out
  useEffect(() => {
    if (!scanTimedOut) return;
    const timer = window.setTimeout(refresh, 30000);
    return () => window.clearTimeout(timer);
  }, [scanTimedOut, refresh]);
  const isCheckingAccess = target.cwd !== null && access.isPending;
  return {
    canReadFiles,
    isCheckingAccess,
    matches: result.data?.matches ?? EMPTY_MATCHES,
    error:
      target.cwd === null || isCheckingAccess
        ? null
        : !canReadFiles
          ? access.error
          : tooLong
            ? resolve(
                msg("Search is limited to {count} characters.", {
                  count: PROJECT_SEARCH_CONTENTS_QUERY_MAX_LENGTH,
                }),
              )
            : result.error,
    isPending:
      isCheckingAccess ||
      (canReadFiles && hasQuery && !tooLong && (query !== debounced || result.isPending)),
    hasQuery,
    truncated: result.data?.truncated ?? false,
    invalidRegex: target.useRegex && result.data?.regexFallbackError !== undefined,
  };
}
export type TurnItemDetailSource = (input: {
  readonly threadId: ThreadId;
  readonly itemId: TurnItemId;
  readonly revision: string;
}) => Atom.Atom<AsyncResult.AsyncResult<OrchestrationV2GetTurnItemResult, unknown>>;
export function useTurnItemDetail(
  input: Parameters<TurnItemDetailSource>[0] | null,
  source: TurnItemDetailSource = orchestration.turnItem,
) {
  return useServerQuery(input === null ? null : source(input));
}
