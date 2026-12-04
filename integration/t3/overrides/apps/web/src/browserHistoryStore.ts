import { type ProjectRef, type ThreadRef } from "@t3tools/contracts/single-server";
import {
  projectKey as projectRefKey,
  threadKey as threadRefKey,
  projectRef as makeProjectRef,
} from "@t3tools/client-runtime/single-server/references";
import { INCOGNITO_BROWSER_PROFILE_ID, type PreviewSessionSnapshot } from "@t3tools/contracts";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";

import { normalizePreviewUrl } from "@t3tools/shared/preview";
import {
  previewStateAtom,
  previewThreadRefsAtom,
  readThreadPreviewState,
  type ThreadPreviewState,
} from "~/previewStateStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { readThreadShell, useQuietThreadShell } from "~/state/entities";

import { isLocalLoopbackHost, normalizeHostname } from "@t3tools/shared/hostClassification";
import { useComposerDraftStore } from "./composerDraftStore";
export type BrowserHistoryEntry = { url: string; lastVisitedAt: number; title?: string };

export const BROWSER_HISTORY_MAX_ENTRIES_PER_PROJECT = 50;
export const BROWSER_HISTORY_MAX_PROJECTS = 20;
const BROWSER_HISTORY_MAX_URL_LENGTH = 2048;
const BROWSER_HISTORY_MAX_TITLE_LENGTH = 512;
const MAX_VALID_DATE_MS = 8_640_000_000_000_000;

export function isValidHistoryTimestamp(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= MAX_VALID_DATE_MS
  );
}

export function normalizeHistoryUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(normalizePreviewUrl(raw));
  } catch {
    return null;
  }
  parsed.username = parsed.password = "";
  return parsed.href.length > BROWSER_HISTORY_MAX_URL_LENGTH ? null : parsed.href;
}

function titleLookupKey(normalized: string, serverHostname?: string | null): string {
  const parsed = new URL(visitLookupKey(normalized, serverHostname));
  if (parsed.pathname !== "/" && parsed.pathname.endsWith("/"))
    parsed.pathname = parsed.pathname.slice(0, -1);
  return parsed.href;
}

function visitLookupKey(normalized: string, serverHostname?: string | null): string {
  const parsed = new URL(normalized);
  const host = normalizeHostname(parsed.hostname);
  const serverHost = serverHostname && normalizeHostname(serverHostname);
  if (isLocalLoopbackHost(host) || host === "0.0.0.0" || host === serverHost)
    parsed.hostname = "local";
  return parsed.href;
}

function isStableLocalUrl(normalized: string): boolean {
  const host = normalizeHostname(new URL(normalized).hostname);
  return isLocalLoopbackHost(host) || host === "0.0.0.0";
}

export function upsertHistoryEntry(
  entries: ReadonlyArray<BrowserHistoryEntry>,
  url: string,
  at: number,
  options?: { insertOrdered?: boolean; serverHostname?: string | null },
): BrowserHistoryEntry[] {
  const key = visitLookupKey(url, options?.serverHostname);
  const existing = entries.find(
    (candidate) => visitLookupKey(candidate.url, options?.serverHostname) === key,
  );
  const rest = entries.filter(
    (candidate) => visitLookupKey(candidate.url, options?.serverHostname) !== key,
  );
  const visitedAt =
    options?.insertOrdered && existing && existing.lastVisitedAt > at ? existing.lastVisitedAt : at;
  const storedUrl =
    existing && (isStableLocalUrl(existing.url) || !isStableLocalUrl(url)) ? existing.url : url;
  const entry: BrowserHistoryEntry = existing
    ? { ...existing, url: storedUrl, lastVisitedAt: visitedAt }
    : { url, lastVisitedAt: visitedAt };
  if (!options?.insertOrdered)
    return [entry, ...rest].slice(0, BROWSER_HISTORY_MAX_ENTRIES_PER_PROJECT);
  const index = rest.findIndex((candidate) => candidate.lastVisitedAt < entry.lastVisitedAt);
  const next = index === -1 ? [...rest, entry] : rest.toSpliced(index, 0, entry);
  return next.slice(0, BROWSER_HISTORY_MAX_ENTRIES_PER_PROJECT);
}

function evictExcessProjects(
  byProjectKey: Record<string, BrowserHistoryEntry[]>,
): Record<string, BrowserHistoryEntry[]> {
  const keys = Object.keys(byProjectKey);
  if (keys.length <= BROWSER_HISTORY_MAX_PROJECTS) return byProjectKey;
  const kept = keys
    .toSorted(
      (a, b) =>
        (byProjectKey[b]?.[0]?.lastVisitedAt ?? 0) - (byProjectKey[a]?.[0]?.lastVisitedAt ?? 0),
    )
    .slice(0, BROWSER_HISTORY_MAX_PROJECTS);
  return Object.fromEntries(kept.map((key) => [key, byProjectKey[key] ?? []]));
}

export function decodePersistedBrowserHistoryState(persistedState: unknown): {
  byProjectKey: Record<string, BrowserHistoryEntry[]>;
} {
  if (!persistedState || typeof persistedState !== "object") return { byProjectKey: {} };
  const raw = (persistedState as { byProjectKey?: unknown }).byProjectKey;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { byProjectKey: {} };
  const byProjectKey: Record<string, BrowserHistoryEntry[]> = {};
  for (const [projectKey, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(value)) continue;
    const seenUrls = new Set<string>();
    const entries = value
      .flatMap<BrowserHistoryEntry>((candidate) => {
        if (!candidate || typeof candidate !== "object") return [];
        const { url, lastVisitedAt, title } = candidate as Record<string, unknown>;
        if (typeof url !== "string") return [];
        const normalizedUrl = normalizeHistoryUrl(url);
        if (!normalizedUrl) return [];
        if (!isValidHistoryTimestamp(lastVisitedAt)) return [];
        return [
          {
            url: normalizedUrl,
            lastVisitedAt,
            ...(typeof title === "string" && title.length > 0
              ? { title: title.slice(0, BROWSER_HISTORY_MAX_TITLE_LENGTH) }
              : {}),
          },
        ];
      })
      .toSorted((a, b) => b.lastVisitedAt - a.lastVisitedAt)
      .filter((entry) => {
        const key = visitLookupKey(entry.url);
        if (seenUrls.has(key)) return false;
        seenUrls.add(key);
        return true;
      })
      .slice(0, BROWSER_HISTORY_MAX_ENTRIES_PER_PROJECT);
    if (entries.length > 0) byProjectKey[projectKey] = entries;
  }
  return { byProjectKey: evictExcessProjects(byProjectKey) };
}

const BROWSER_HISTORY_STORAGE_KEY = "paperkite:single-server-v2:browser-history:v1";

const MAX_PERSISTED_THREAD_MAPPINGS = 100;
const PENDING_MAX_PER_THREAD = 10;
const PENDING_MAX_THREADS = 20;

type PendingVisit = { url: string; at: number; serverHostname: string | null };

interface BrowserHistoryStoreState {
  byProjectKey: Record<string, BrowserHistoryEntry[]>;
  projectKeyByThreadKey: Record<string, string>;
  pendingVisitsByThreadKey: Record<string, PendingVisit[]>;
  recordVisit: (
    projectKey: string,
    url: string,
    at: number,
    options?: { insertOrdered?: boolean; serverHostname?: string | null },
  ) => void;
  setTitleForUrl: (
    projectKey: string,
    url: string,
    title: string,
    options?: { serverHostname?: string | null; onlyIfUntitled?: boolean },
  ) => void;
  removeUrl: (projectKey: string, url: string) => void;
  registerThreadProject: (ref: ThreadRef, projectKey: string) => void;
}

function addPendingByThread<T>(
  pendingByThreadKey: Record<string, T[]>,
  threadKey: string,
  item: T,
): Record<string, T[]> {
  const existing = pendingByThreadKey[threadKey] ?? [];
  const next = { ...pendingByThreadKey };
  next[threadKey] = [...existing, item].slice(-PENDING_MAX_PER_THREAD);
  const keys = Object.keys(next);
  if (keys.length > PENDING_MAX_THREADS) {
    const oldestKey = keys[0];
    if (oldestKey !== undefined && oldestKey !== threadKey) delete next[oldestKey];
  }
  return next;
}

type PersistedBrowserHistory = Pick<
  BrowserHistoryStoreState,
  "byProjectKey" | "projectKeyByThreadKey"
>;

type UpdateHistory = (state: PersistedBrowserHistory) => PersistedBrowserHistory;

function boundThreadMappings(
  previous: PersistedBrowserHistory,
  next: PersistedBrowserHistory,
): PersistedBrowserHistory {
  return {
    ...next,
    projectKeyByThreadKey: Object.fromEntries(
      Object.entries(next.projectKeyByThreadKey)
        // Keep new registrations for empty projects, but drop projects that lost their history.
        .filter(
          ([, projectKey]) =>
            !Object.hasOwn(previous.byProjectKey, projectKey) ||
            Object.hasOwn(next.byProjectKey, projectKey),
        )
        .slice(-MAX_PERSISTED_THREAD_MAPPINGS),
    ),
  };
}

const HISTORY_OBJECT_STORE = "history";
const EMPTY_PERSISTED_HISTORY: PersistedBrowserHistory = {
  byProjectKey: {},
  projectKeyByThreadKey: {},
};
let historyDatabase: Promise<IDBDatabase> | undefined;
let historyChannel: BroadcastChannel | undefined;

function readFallbackHistorySnapshot(): { text: string; history: PersistedBrowserHistory } | null {
  try {
    const text = window.localStorage.getItem(BROWSER_HISTORY_STORAGE_KEY);
    if (text === null) return null;
    const parsed: { state?: unknown } | null = JSON.parse(text);
    return {
      text,
      history: {
        ...decodePersistedBrowserHistoryState(parsed?.state),
        projectKeyByThreadKey: decodePersistedThreadProjectKeys(parsed?.state),
      },
    };
  } catch {
    return null;
  }
}

function readFallbackHistory<Missing = PersistedBrowserHistory>(
  missing: Missing = EMPTY_PERSISTED_HISTORY as Missing,
): PersistedBrowserHistory | Missing {
  return readFallbackHistorySnapshot()?.history ?? missing;
}

function retireCommittedFallback(text: string): void {
  try {
    // Only retire the new-format snapshot this transaction consumed, not a newer outage write.
    if (window.localStorage.getItem(BROWSER_HISTORY_STORAGE_KEY) === text)
      window.localStorage.removeItem(BROWSER_HISTORY_STORAGE_KEY);
  } catch {}
}

// Both backends use the new origin-only format; merge writes made during an IndexedDB outage.
function mergeFallbackHistory(
  saved: PersistedBrowserHistory,
  fallback: PersistedBrowserHistory,
): PersistedBrowserHistory {
  const byProjectKey = { ...saved.byProjectKey };
  for (const [projectKey, entries] of Object.entries(fallback.byProjectKey))
    byProjectKey[projectKey] = [...(byProjectKey[projectKey] ?? []), ...entries];
  return {
    ...decodePersistedBrowserHistoryState({ byProjectKey }),
    projectKeyByThreadKey: { ...fallback.projectKeyByThreadKey, ...saved.projectKeyByThreadKey },
  };
}

// Without IndexedDB, merge into the freshest localStorage snapshot so a reload keeps new visits.
function transactFallbackHistory(update: UpdateHistory, current: PersistedBrowserHistory) {
  const previous = readFallbackHistory(current);
  const next = update(previous);
  if (next === previous) return previous;
  const history = boundThreadMappings(previous, next);
  try {
    window.localStorage.setItem(
      BROWSER_HISTORY_STORAGE_KEY,
      JSON.stringify({ state: history, version: 1 }),
    );
  } catch {
    // History stays in memory when the browser denies both storage APIs.
  }
  return history;
}

function invalidateHistoryDatabase(opening: Promise<IDBDatabase>): void {
  if (historyDatabase === opening) historyDatabase = undefined;
}

function openHistoryDatabase() {
  if (historyDatabase) return historyDatabase;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(BROWSER_HISTORY_STORAGE_KEY, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(HISTORY_OBJECT_STORE);
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => invalidateHistoryDatabase(opening);
      db.onversionchange = () => {
        invalidateHistoryDatabase(opening);
        db.close();
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
  historyDatabase = opening;
  void opening.catch(() => invalidateHistoryDatabase(opening));
  return opening;
}

async function transactIndexedHistory(update?: UpdateHistory, retry = true) {
  const opening = openHistoryDatabase();
  const db = await opening;
  let transaction: IDBTransaction;
  try {
    transaction = db.transaction(HISTORY_OBJECT_STORE, update ? "readwrite" : "readonly");
  } catch (error) {
    if (error instanceof DOMException && error.name === "InvalidStateError") {
      invalidateHistoryDatabase(opening);
      if (retry) return transactIndexedHistory(update, false);
    }
    throw error;
  }
  return new Promise<{ history: PersistedBrowserHistory; changed: boolean }>((resolve, reject) => {
    const store = transaction.objectStore(HISTORY_OBJECT_STORE);
    const request = store.get(BROWSER_HISTORY_STORAGE_KEY);
    let history: PersistedBrowserHistory;
    let changed = false;
    let fallbackSnapshot: ReturnType<typeof readFallbackHistorySnapshot> = null;
    request.onsuccess = () => {
      const saved = request.result as PersistedBrowserHistory | undefined;
      fallbackSnapshot = update ? readFallbackHistorySnapshot() : null;
      const fallback = fallbackSnapshot?.history ?? null;
      const previous =
        saved && fallback
          ? mergeFallbackHistory(saved, fallback)
          : (saved ?? fallback ?? EMPTY_PERSISTED_HISTORY);
      const next = update?.(previous) ?? previous;
      history = next === previous ? previous : boundThreadMappings(previous, next);
      changed = history !== saved;
      if (update && changed) store.put(history, BROWSER_HISTORY_STORAGE_KEY);
    };
    transaction.oncomplete = () => {
      if (fallbackSnapshot) retireCommittedFallback(fallbackSnapshot.text);
      resolve({ history, changed });
    };
    transaction.onabort = () => reject(transaction.error);
  });
}

export const useBrowserHistoryStore = create<BrowserHistoryStoreState>()((set, get) => {
  const publish = ({ byProjectKey }: PersistedBrowserHistory) => {
    if (byProjectKey !== get().byProjectKey) set({ byProjectKey });
  };
  const updateHistory = (update: UpdateHistory) => {
    if (typeof window === "undefined") {
      publish(update(get()));
      return;
    }
    void transactIndexedHistory(update).then(
      ({ history, changed }) => {
        publish(history);
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is scoped to the origin
        if (changed) historyChannel?.postMessage(null);
      },
      () => {
        const { byProjectKey, projectKeyByThreadKey } = get();
        publish(transactFallbackHistory(update, { byProjectKey, projectKeyByThreadKey }));
      },
    );
  };

  return mergeBrowserHistoryState(undefined, {
    byProjectKey: {},
    projectKeyByThreadKey: {},
    pendingVisitsByThreadKey: {},
    recordVisit: (projectKey, url, at, options) => {
      const normalized = normalizeHistoryUrl(url);
      if (!normalized) return;
      updateHistory((state) => {
        const entries = state.byProjectKey[projectKey] ?? [];
        return {
          ...state,
          byProjectKey: evictExcessProjects({
            ...state.byProjectKey,
            [projectKey]: upsertHistoryEntry(entries, normalized, at, {
              ...options,
              insertOrdered: options?.insertOrdered || (entries[0]?.lastVisitedAt ?? at) > at,
            }),
          }),
        };
      });
    },
    setTitleForUrl: (projectKey, url, title, options) => {
      const normalized = normalizeHistoryUrl(url);
      const trimmed = title.trim().slice(0, BROWSER_HISTORY_MAX_TITLE_LENGTH);
      if (!normalized || trimmed.length === 0) return;
      const key = titleLookupKey(normalized, options?.serverHostname);
      updateHistory((state) => {
        const entries = state.byProjectKey[projectKey];
        const index =
          entries?.findIndex(
            (candidate) => titleLookupKey(candidate.url, options?.serverHostname) === key,
          ) ?? -1;
        const entry = entries?.[index];
        if (
          !entries ||
          !entry ||
          entry.title === trimmed ||
          (entry.title && options?.onlyIfUntitled)
        )
          return state;
        return {
          ...state,
          byProjectKey: {
            ...state.byProjectKey,
            [projectKey]: entries.with(index, { ...entry, title: trimmed }),
          },
        };
      });
    },
    removeUrl: (projectKey, url) => {
      const normalized = normalizeHistoryUrl(url);
      if (!normalized) return;
      updateHistory((state) => {
        const entries = state.byProjectKey[projectKey];
        if (!entries) return state;
        const next = entries.filter((candidate) => candidate.url !== normalized);
        if (next.length === entries.length) return state;
        const byProjectKey = { ...state.byProjectKey };
        if (next.length === 0) delete byProjectKey[projectKey];
        else byProjectKey[projectKey] = next;
        return { ...state, byProjectKey };
      });
    },
    registerThreadProject: (ref, projectKey) => {
      const threadKey = threadRefKey(ref);
      const state = get();
      const pendingVisits = state.pendingVisitsByThreadKey[threadKey];
      if (state.projectKeyByThreadKey[threadKey] === projectKey && !pendingVisits) return;
      const nextPendingVisits = { ...state.pendingVisitsByThreadKey };
      delete nextPendingVisits[threadKey];
      set({
        projectKeyByThreadKey: { ...state.projectKeyByThreadKey, [threadKey]: projectKey },
        pendingVisitsByThreadKey: nextPendingVisits,
      });
      updateHistory((shared) =>
        shared.projectKeyByThreadKey[threadKey] === projectKey
          ? shared
          : {
              ...shared,
              projectKeyByThreadKey: { ...shared.projectKeyByThreadKey, [threadKey]: projectKey },
            },
      );
      for (const visit of pendingVisits ?? [])
        get().recordVisit(projectKey, visit.url, visit.at, {
          insertOrdered: true,
          serverHostname: visit.serverHostname,
        });
      if (pendingVisits)
        recordPreviewTitles(ref, readThreadPreviewState(ref), {
          urls: pendingVisits.map((visit) => visit.url),
        });
    },
  });
});

if (typeof window !== "undefined") {
  try {
    historyChannel = new BroadcastChannel(BROWSER_HISTORY_STORAGE_KEY);
  } catch {
    // History still persists when the browser cannot send change notifications.
  }
  if (historyChannel) {
    historyChannel.onmessage = () => {
      void transactIndexedHistory().then(
        ({ history }) => useBrowserHistoryStore.setState({ byProjectKey: history.byProjectKey }),
        () => undefined,
      );
    };
  }
  const hydrate = (history: PersistedBrowserHistory) => {
    useBrowserHistoryStore.setState((state) => ({
      byProjectKey: history.byProjectKey,
      projectKeyByThreadKey: {
        ...decodePersistedThreadProjectKeys(history, history.byProjectKey),
        ...state.projectKeyByThreadKey,
      },
    }));
  };
  void transactIndexedHistory((history) => history).then(
    ({ history }) => hydrate(history),
    () => hydrate(readFallbackHistory()),
  );
  import.meta.hot?.dispose(() => {
    historyChannel?.close();
    historyChannel = undefined;
    void historyDatabase?.then(
      (db) => db.close(),
      () => undefined,
    );
  });
}

export function mergeBrowserHistoryState(
  persistedState: unknown,
  currentState: BrowserHistoryStoreState,
): BrowserHistoryStoreState {
  const migrated = decodePersistedBrowserHistoryState(persistedState);
  return {
    ...currentState,
    ...migrated,
    projectKeyByThreadKey: decodePersistedThreadProjectKeys(persistedState, migrated.byProjectKey),
    pendingVisitsByThreadKey: {},
  };
}

function decodePersistedThreadProjectKeys(
  persistedState: unknown,
  byProjectKey?: Record<string, BrowserHistoryEntry[]>,
): Record<string, string> {
  if (!persistedState || typeof persistedState !== "object") return {};
  const raw = (persistedState as { projectKeyByThreadKey?: unknown }).projectKeyByThreadKey;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const entries = Object.entries(raw as Record<string, unknown>).filter(
    (entry): entry is [string, string] =>
      typeof entry[1] === "string" && (!byProjectKey || Object.hasOwn(byProjectKey, entry[1])),
  );
  return Object.fromEntries(entries.slice(-MAX_PERSISTED_THREAD_MAPPINGS));
}

/** Server threads name their project in the shell; drafts in the composer draft store. */
function readThreadProjectRef(ref: ThreadRef): ProjectRef | null {
  const projectId = readThreadShell(ref)?.projectId;
  if (projectId) return makeProjectRef(projectId);
  const draft = useComposerDraftStore.getState().getDraftSessionByRef(ref);
  return draft ? makeProjectRef(draft.projectId) : null;
}

function resolveThreadProjectKey(ref: ThreadRef): string | undefined {
  const state = useBrowserHistoryStore.getState();
  const project = readThreadProjectRef(ref);
  if (!project) return state.projectKeyByThreadKey[threadRefKey(ref)];
  const key = projectRefKey(project);
  state.registerThreadProject(ref, key);
  return key;
}

export function recordVisitForThread(ref: ThreadRef, url: string, at?: number): void {
  const threadKey = threadRefKey(ref);
  const projectKey = resolveThreadProjectKey(ref);
  const state = useBrowserHistoryStore.getState();
  const visitAt = at ?? Date.now();
  const serverHostname = typeof window === "undefined" ? null : window.location.hostname;
  if (!projectKey) {
    useBrowserHistoryStore.setState({
      pendingVisitsByThreadKey: addPendingByThread(state.pendingVisitsByThreadKey, threadKey, {
        url,
        at: visitAt,
        serverHostname,
      }),
    });
    return;
  }
  state.recordVisit(projectKey, url, visitAt, { serverHostname });
  // A page can settle before the address bar records its visit.
  recordPreviewTitles(ref, readThreadPreviewState(ref), { urls: [url] });
}

/**
 * History is shared across a project's threads and settled sessions are retained,
 * so replaying an old settle would clobber another thread's newer title. Visits
 * only fill untitled entries; settles apply only pages that loaded or retitled.
 */
function recordPreviewTitles(
  ref: ThreadRef,
  preview: ThreadPreviewState,
  only:
    | { readonly urls: ReadonlyArray<string> }
    | { readonly changedSince: ThreadPreviewState["sessions"] },
): void {
  const state = useBrowserHistoryStore.getState();
  const projectKey = state.projectKeyByThreadKey[threadRefKey(ref)];
  if (!projectKey) return;
  const serverHostname = typeof window === "undefined" ? null : window.location.hostname;
  const titleKey = (url: string) => {
    const normalized = normalizeHistoryUrl(url);
    return normalized ? titleLookupKey(normalized, serverHostname) : null;
  };
  const visitKeys = "urls" in only ? new Set(only.urls.map(titleKey)) : null;
  // Resizes and list reconciles replace a session without loading a new page.
  const settledAgain = (session: PreviewSessionSnapshot, previous?: PreviewSessionSnapshot) =>
    previous?.navStatus._tag === "Success" &&
    session.navStatus._tag === "Success" &&
    previous.navStatus.url === session.navStatus.url &&
    previous.navStatus.title === session.navStatus.title;
  const include = (session: PreviewSessionSnapshot, url: string) =>
    "changedSince" in only
      ? !settledAgain(session, only.changedSince[session.tabId])
      : (visitKeys?.has(titleKey(url)) ?? false);
  // A fill uses the newest eligible title first because it only sets an untitled entry.
  const sessions = Object.values(preview.sessions).toSorted((a, b) =>
    "urls" in only
      ? b.updatedAt.localeCompare(a.updatedAt)
      : a.updatedAt.localeCompare(b.updatedAt),
  );
  for (const session of sessions) {
    const status = session.navStatus;
    if (session.profileId === INCOGNITO_BROWSER_PROFILE_ID) continue;
    if (status._tag !== "Success" || !status.title || !include(session, status.url)) continue;
    state.setTitleForUrl(projectKey, status.url, status.title, {
      serverHostname,
      onlyIfUntitled: "urls" in only,
    });
  }
}

/** Records settled page titles for every thread with previews, for the life of the page. */
export function startPreviewTitleRecording(): () => void {
  const followed = new Map<string, () => void>();
  const followNewThreads = (refs: ReadonlyMap<string, ThreadRef>) => {
    for (const [threadKey, threadRef] of refs) {
      if (followed.has(threadKey)) continue;
      const atom = previewStateAtom(threadKey);
      let previousSessions = appAtomRegistry.get(atom).sessions;
      followed.set(
        threadKey,
        appAtomRegistry.subscribe(atom, (next) => {
          if (next.sessions === previousSessions) return;
          const changedSince = previousSessions;
          previousSessions = next.sessions;
          recordPreviewTitles(threadRef, next, { changedSince });
        }),
      );
    }
  };
  const stopIndex = appAtomRegistry.subscribe(previewThreadRefsAtom, followNewThreads, {
    immediate: true,
  });
  return () => {
    stopIndex();
    for (const stop of followed.values()) stop();
  };
}

export function removeUrlForThread(ref: ThreadRef, url: string): void {
  const projectKey = resolveThreadProjectKey(ref);
  if (!projectKey) return;
  useBrowserHistoryStore.getState().removeUrl(projectKey, url);
}

const EMPTY_HISTORY: ReadonlyArray<BrowserHistoryEntry> = [];

function useThreadHistoryProjectKey(ref: ThreadRef): string | null {
  const shellProjectId = useQuietThreadShell(ref)?.projectId ?? null;
  const draftProjectId = useComposerDraftStore(
    (state) => state.getDraftSessionByRef(ref)?.projectId ?? null,
  );
  const registered = useBrowserHistoryStore(
    (state) => state.projectKeyByThreadKey[threadRefKey(ref)] ?? null,
  );
  return shellProjectId ?? draftProjectId ?? registered;
}

export function useThreadRecentHistory(
  ref: ThreadRef,
  limit: number,
): ReadonlyArray<BrowserHistoryEntry> {
  const projectKey = useThreadHistoryProjectKey(ref);
  return useBrowserHistoryStore(
    useShallow((state) => {
      const entries = projectKey ? state.byProjectKey[projectKey] : undefined;
      return entries && entries.length > 0 ? entries.slice(0, limit) : EMPTY_HISTORY;
    }),
  );
}

export function resetBrowserHistoryForTests(): void {
  useBrowserHistoryStore.setState({
    byProjectKey: {},
    projectKeyByThreadKey: {},
    pendingVisitsByThreadKey: {},
  });
}
