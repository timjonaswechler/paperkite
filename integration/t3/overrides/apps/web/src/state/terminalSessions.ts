import { useAtomValue } from "@effect/atom-react";
import type { ThreadRef } from "@t3tools/contracts/single-server";
import {
  TerminalAttachInput,
  ThreadId,
  type TerminalSummary,
} from "@t3tools/contracts/single-server";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { arrayElementsEqual } from "./collections";
import { msg } from "gt-react";
import { m } from "~/i18n/messages";
import { formatServerQueryError } from "./query";
import { terminal } from "./terminal";
import {
  combineTerminalSessionState,
  EMPTY_TERMINAL_BUFFER_STATE,
  EMPTY_TERMINAL_SESSION_STATE,
  selectRunningSubprocessTerminalIds,
  type KnownTerminalSession,
  type TerminalSessionState,
} from "./terminalSession";

const EMPTY_SESSIONS: ReadonlyArray<KnownTerminalSession> = [];
const sessionsBySummary = new WeakMap<TerminalSummary, KnownTerminalSession>();
const groupsByAnchor = new WeakMap<
  TerminalSummary,
  {
    all?: WeakRef<ReadonlyArray<KnownTerminalSession>>;
    thread?: WeakRef<ReadonlyArray<KnownTerminalSession>>;
  }
>();
const metadataViews = new WeakMap<
  ReadonlyArray<TerminalSummary>,
  Map<ThreadId | null, ReadonlyArray<KnownTerminalSession>>
>();
export function selectKnownTerminalSessions(
  metadata: ReadonlyArray<TerminalSummary> | null,
  threadId: ThreadId | null,
): ReadonlyArray<KnownTerminalSession> {
  if (metadata === null || metadata.length === 0) return EMPTY_SESSIONS;
  let views = metadataViews.get(metadata);
  if (views === undefined) {
    views = new Map();
    metadataViews.set(metadata, views);
  }
  const previous = views.get(threadId);
  if (previous !== undefined) return previous;
  const compare = new Intl.Collator(undefined, { numeric: true }).compare;
  const sessions = metadata
    .filter((summary) => threadId === null || summary.threadId === threadId)
    .toSorted((left, right) => compare(left.terminalId, right.terminalId))
    .map((summary) => {
      let session = sessionsBySummary.get(summary);
      if (session === undefined) {
        session = {
          target: { threadId: ThreadId.make(summary.threadId), terminalId: summary.terminalId },
          state: combineTerminalSessionState(summary, EMPTY_TERMINAL_BUFFER_STATE),
        };
        sessionsBySummary.set(summary, session);
      }
      return session;
    });
  const anchor = sessions[0]?.state.summary;
  if (anchor === null || anchor === undefined) return EMPTY_SESSIONS;
  const kind = threadId === null ? "all" : "thread";
  const group = groupsByAnchor.get(anchor) ?? {};
  const held = group[kind]?.deref();
  const result = held !== undefined && arrayElementsEqual(held, sessions) ? held : sessions;
  if (result !== held) groupsByAnchor.set(anchor, { ...group, [kind]: new WeakRef(result) });
  views.set(threadId, result);
  return result;
}
const emptySession = Atom.make(EMPTY_TERMINAL_SESSION_STATE);
const decodeAttach = Schema.decodeUnknownOption(Schema.fromJsonString(TerminalAttachInput));
const attached = Atom.family((key: string) => {
  const decoded = decodeAttach(key);
  if (Option.isNone(decoded))
    return Atom.make<TerminalSessionState>({
      ...EMPTY_TERMINAL_SESSION_STATE,
      status: "error",
      error: m(msg("Invalid terminal launch input")),
    });
  const input = decoded.value;
  return Atom.make((get): TerminalSessionState => {
    const attach = get(terminal.attach(input));
    const summaries = AsyncResult.getOrElse(get(terminal.metadata(null)), () => null);
    const summary =
      summaries?.find(
        (row) => row.threadId === input.threadId && row.terminalId === input.terminalId,
      ) ?? null;
    const state = combineTerminalSessionState(
      summary,
      AsyncResult.getOrElse(attach, () => EMPTY_TERMINAL_BUFFER_STATE),
    );
    return attach._tag === "Failure"
      ? { ...state, status: "error", error: formatServerQueryError(attach.cause) }
      : state;
  });
});
export function attachedTerminalSessionAtom(input: TerminalAttachInput | null) {
  return input === null ? emptySession : attached(JSON.stringify(input));
}
const known = Atom.family((threadId: ThreadId | null) => {
  let previous: ReadonlyArray<KnownTerminalSession> | null = null;
  return Atom.make((get) => {
    const result = get(terminal.metadata(null));
    if (!AsyncResult.isSuccess(result)) return null;
    const next = selectKnownTerminalSessions(result.value, threadId);
    if (previous === null || !arrayElementsEqual(previous, next)) previous = next;
    return previous;
  });
});
export function knownTerminalSessionsAtom(threadId: ThreadId | null) {
  return known(threadId);
}
export function useKnownTerminalSessions(ref: ThreadRef | null = null) {
  return useAtomValue(known(ref?.threadId ?? null));
}
interface DrawerSessions {
  readonly sessions: ReadonlyArray<KnownTerminalSession>;
  readonly snapshotId: string | symbol;
}
const drawer = Atom.family((threadId: ThreadId) =>
  Atom.make((get): DrawerSessions | null => {
    const result = get(terminal.metadataFeed(null));
    if (!AsyncResult.isSuccess(result)) return null;
    return {
      sessions: selectKnownTerminalSessions(result.value.terminals, threadId),
      snapshotId: result.value.snapshotId,
    };
  }).pipe(
    Atom.withEquality<DrawerSessions | null>(
      (left, right) => left?.sessions === right?.sessions && left?.snapshotId === right?.snapshotId,
    ),
  ),
);
export function useTerminalDrawerSessions(ref: ThreadRef) {
  return useAtomValue(drawer(ref.threadId));
}
export function useThreadRunningTerminalIds(ref: ThreadRef | null): ReadonlyArray<string> {
  const sessions = useKnownTerminalSessions(ref);
  return ref === null ? [] : selectRunningSubprocessTerminalIds(sessions ?? []);
}
const labelsAtom = Atom.make((get) => {
  const result = get(terminal.metadata(null));
  const labels = new Map<string, string>();
  if (AsyncResult.isSuccess(result))
    for (const row of result.value)
      if (!labels.has(row.threadId)) labels.set(row.threadId, row.label);
  const previous = get.self<ReadonlyMap<string, string>>();
  return Option.isSome(previous) &&
    labels.size === previous.value.size &&
    [...labels].every(([id, label]) => previous.value.get(id) === label)
    ? previous.value
    : labels;
});
export function useTerminalLabelsByThreadKey() {
  return useAtomValue(labelsAtom);
}
