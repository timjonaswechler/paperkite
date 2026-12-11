import {
  ClientSettingsSchema,
  PROJECT_SCOPED_SERVER_SETTING_KEYS,
  ServerSettings,
  globalIdleCompaction,
  isNullableProjectSettingsOverride,
  readsIdleCompactionModes,
  type ClientSettingsPatch,
  type ProjectId,
  type ProjectScopedServerSettingKey,
  type ProjectSettingsOverrides,
  type ServerSettingsPatch,
  type T3ProjectFile,
} from "@t3tools/contracts/single-server";
import {
  clearProjectSettingsOverrides,
  resolveProjectSettings,
  type ProjectSettingSource,
} from "@t3tools/shared/projectSettings";
import { applyServerSettingsPatch } from "@t3tools/shared/serverSettings";
import { msg } from "gt-react";
import { m } from "~/i18n/messages";
import * as Equal from "effect/Equal";
import * as Schema from "effect/Schema";
import { ClientServerSettingsPatch } from "@t3tools/contracts/single-server/settings";
import { Atom } from "effect/reactivity";
import type { ResolvedSettingsScope } from "./settingsScope";

export type ScopedSettingsPatch = ServerSettingsPatch & ClientSettingsPatch;
const SERVER_KEYS = new Set(Object.keys(ServerSettings.fields));
const CLIENT_KEYS = new Set(Object.keys(ClientSettingsSchema.fields));
const isSupportedServerPatch = Schema.is(ClientServerSettingsPatch);
const PROJECT_KEYS = new Set<string>(PROJECT_SCOPED_SERVER_SETTING_KEYS);
export function isProjectScopedSettingKey(key: string): key is ProjectScopedServerSettingKey {
  return PROJECT_KEYS.has(key);
}
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export interface PendingScopedWrite {
  readonly save: object;
  readonly patch: ServerSettingsPatch;
  readonly settledOver?: ServerSettings;
}
export const pendingScopedWritesAtom = Atom.make<readonly PendingScopedWrite[]>([]).pipe(
  Atom.keepAlive,
);
const pendingApplies = (write: PendingScopedWrite, settings: ServerSettings) =>
  write.settledOver === undefined || write.settledOver === settings;
export function settlePendingScopedWrites(
  writes: readonly PendingScopedWrite[],
  save: object,
  current: ServerSettings | null,
  saved?: ServerSettings,
) {
  return writes.flatMap((write) => {
    if (current === null) return [];
    if (write.save !== save) return pendingApplies(write, current) ? [write] : [];
    return saved === undefined || Equal.equals(current, saved)
      ? []
      : [{ ...write, settledOver: current }];
  });
}
export function applyPendingScopedWrites(
  settings: ServerSettings,
  writes: readonly PendingScopedWrite[],
) {
  return writes.reduce(
    (current, write) =>
      pendingApplies(write, settings) ? applyServerSettingsPatch(current, write.patch) : current,
    settings,
  );
}
export interface ScopedSettingsTarget {
  readonly label: string;
  readonly projectId: ProjectId | null;
  readonly settings: ServerSettings;
  readonly sources: Readonly<Record<ProjectScopedServerSettingKey, ProjectSettingSource>>;
}
export function resolveScopedSettingsTarget(
  scope: ResolvedSettingsScope,
  settings: ServerSettings | null,
  projectFile?: T3ProjectFile | null,
): ScopedSettingsTarget | null {
  if (settings === null || scope.kind === "unavailable") return null;
  const projectId = scope.kind === "project" ? scope.project.id : null;
  const project = scope.kind === "project" ? scope.project : null;
  const resolved =
    projectFile === undefined
      ? resolveProjectSettings(settings, projectId, project)
      : resolveProjectSettings(settings, projectId, project, projectFile);
  return { label: scope.label, projectId, ...resolved };
}
export function scopedSettingsSource(
  target: Pick<ScopedSettingsTarget, "sources"> | null,
  keys: readonly (keyof ServerSettings)[],
): ProjectSettingSource | "mixed" {
  const sources = new Set(
    keys.filter(isProjectScopedSettingKey).map((key) => target?.sources[key] ?? "environment"),
  );
  return sources.size > 1 ? "mixed" : (sources.values().next().value ?? "environment");
}
export function scopedIdleCompaction(settings: ServerSettings) {
  return {
    mixed: false,
    neverAvailable: readsIdleCompactionModes(settings),
    mode: globalIdleCompaction(settings),
  };
}

export interface ScopedServerWrite {
  readonly patch: ServerSettingsPatch;
  readonly previous: ServerSettings;
}
export interface ScopedSettingsPlan {
  readonly clientPatch: ClientSettingsPatch;
  readonly hasClientWrite: boolean;
  readonly serverWrite: ScopedServerWrite | null;
  readonly unavailableReason: string | null;
}
const unavailable = (message: string): ScopedSettingsPlan => ({
  clientPatch: {},
  hasClientWrite: false,
  serverWrite: null,
  unavailableReason: message,
});
export function planScopedSettingsPatch(
  scope: ResolvedSettingsScope,
  settings: ServerSettings | null,
  patch: ScopedSettingsPatch,
  options?: { readonly deviceOnly?: boolean },
): ScopedSettingsPlan {
  if (scope.kind === "unavailable") return unavailable(scope.message);
  const entries = Object.entries(patch);
  const serverPatch = Object.fromEntries(
    entries.filter(([key]) => SERVER_KEYS.has(key)),
  ) as ServerSettingsPatch;
  const clientPatch = Object.fromEntries(
    entries.filter(([key]) => CLIENT_KEYS.has(key) && !SERVER_KEYS.has(key)),
  ) as ClientSettingsPatch;
  if (!isSupportedServerPatch(serverPatch))
    return unavailable(m(msg("The server does not support this setting.")));
  if (
    scope.kind === "project" &&
    (Object.keys(serverPatch).some((key) => !isProjectScopedSettingKey(key)) ||
      (options?.deviceOnly !== true && Object.keys(clientPatch).length > 0))
  ) {
    return unavailable("This setting cannot be overridden by a project.");
  }
  if (Object.keys(serverPatch).length > 0 && settings === null)
    return unavailable("Reconnect the server to save this setting.");
  let planned = serverPatch;
  if (scope.kind === "project" && settings !== null && Object.keys(serverPatch).length > 0) {
    const projectId = scope.project.id;
    const current = settings.projectSettingsOverrides[projectId] ?? {};
    const effective = resolveProjectSettings(settings, projectId).settings;
    const next: Record<string, unknown> = { ...current };
    for (const [key, value] of Object.entries<unknown>(serverPatch)) {
      if (
        value === null &&
        !isNullableProjectSettingsOverride(key as ProjectScopedServerSettingKey)
      ) {
        delete next[key];
        continue;
      }
      const base: unknown = effective[key as keyof ServerSettings];
      if (
        object(value) &&
        object(base) &&
        /ModelSelection$/.test(key) &&
        (value.instanceId !== undefined || value.model !== undefined)
      ) {
        next[key] = { instanceId: base.instanceId, model: base.model, ...value };
      } else next[key] = object(value) && object(base) ? { ...base, ...value } : value;
    }
    planned = { projectSettingsOverrides: { [projectId]: next as ProjectSettingsOverrides } };
  }
  return {
    clientPatch,
    hasClientWrite: Object.keys(clientPatch).length > 0,
    serverWrite:
      Object.keys(planned).length > 0 && settings !== null
        ? { patch: planned, previous: settings }
        : null,
    unavailableReason: null,
  };
}
export interface ProjectOverrideEntry {
  readonly projectId: ProjectId;
}
export function listProjectOverrides(
  settings: ServerSettings | null,
  keys: readonly (keyof ServerSettings)[],
): readonly ProjectOverrideEntry[] {
  const scoped = keys.filter(isProjectScopedSettingKey);
  return Object.entries(settings?.projectSettingsOverrides ?? {}).flatMap(([projectId, entry]) =>
    scoped.some((key) => Object.hasOwn(entry, key)) ? [{ projectId: projectId as ProjectId }] : [],
  );
}
export function planProjectOverridesClear(
  settings: ServerSettings | null,
  entries: readonly ProjectOverrideEntry[],
  keys: readonly ProjectScopedServerSettingKey[],
): ScopedSettingsPlan {
  if (settings === null) return unavailable("Reconnect the server to reset overrides.");
  const patch = {
    projectSettingsOverrides: Object.fromEntries(
      entries.map(({ projectId }) => [
        projectId,
        clearProjectSettingsOverrides(settings, projectId, keys),
      ]),
    ),
  };
  return {
    clientPatch: {},
    hasClientWrite: false,
    serverWrite: entries.length > 0 ? { previous: settings, patch } : null,
    unavailableReason: null,
  };
}
export function planScopedSettingsClear(
  scope: ResolvedSettingsScope,
  settings: ServerSettings | null,
  keys: readonly ProjectScopedServerSettingKey[],
): ScopedSettingsPlan {
  return scope.kind === "project"
    ? planProjectOverridesClear(settings, [{ projectId: scope.project.id }], keys)
    : unavailable(
        scope.kind === "unavailable" ? scope.message : "Select a project to reset its override.",
      );
}
function dropped(value: unknown, before: unknown, saved: unknown): boolean {
  if (value === null) return before != null && Equal.equals(saved, before);
  if (object(value) && !Array.isArray(before) && !Array.isArray(saved))
    return Object.entries(value).some(([key, next]) =>
      dropped(
        next,
        object(before) ? before[key] : undefined,
        object(saved) ? saved[key] : undefined,
      ),
    );
  const unchanged =
    typeof value === "string" && typeof before === "string"
      ? value.trim() === before
      : Equal.equals(value, before);
  return !unchanged && Equal.equals(saved, before);
}
type PersistServer = (input: {
  patch: ServerSettingsPatch;
}) => Promise<{ readonly _tag: "Success" | "Failure"; readonly value?: ServerSettings }>;

/** Replan queued project writes over the last response, unless a newer server push arrived. */
export function createScopedSettingsWriter(readSettings: () => ServerSettings | null) {
  let queue: Promise<unknown> = Promise.resolve();
  let response:
    | { settings: ServerSettings; copy: ServerSettings; saved: readonly ServerSettings[] }
    | undefined;
  return (
    planner: (settings: ServerSettings | null) => ScopedSettingsPlan,
    persistServer: PersistServer,
    persistClient: (patch: ClientSettingsPatch) => void,
  ) => {
    const save = queue.then(async () => {
      const copy = readSettings();
      const ownEcho = (value: ServerSettings) =>
        response?.saved.some((saved) => Equal.equals(saved, value)) === true;
      const continues =
        copy !== null && response !== undefined && (response.copy === copy || ownEcho(copy));
      const current = continues ? response!.settings : copy;
      const plan = planner(current);
      if (plan.unavailableReason) return { saved: false, message: plan.unavailableReason };
      if (plan.hasClientWrite) persistClient(plan.clientPatch);
      if (plan.serverWrite === null) return { saved: true, message: null };
      const write = plan.serverWrite;
      const result = await persistServer({ patch: write.patch });
      const savedCopy = readSettings();
      if (result._tag === "Failure" || result.value === undefined)
        return { saved: false, message: m(msg("Setting not saved")) };
      const saved = result.value;
      if (
        savedCopy !== null &&
        (savedCopy === copy ||
          Equal.equals(savedCopy, current) ||
          Equal.equals(savedCopy, saved) ||
          ownEcho(savedCopy))
      ) {
        response = {
          settings: saved,
          copy: savedCopy,
          saved: [...(continues ? response!.saved : []), saved].slice(-8),
        };
      } else response = undefined;
      const unsupported = Object.entries(write.patch).some(([key, value]) =>
        dropped(
          value,
          write.previous[key as keyof ServerSettings],
          saved[key as keyof ServerSettings],
        ),
      );
      return {
        saved: !unsupported,
        message: unsupported ? m(msg("The server does not support this setting.")) : null,
      };
    });
    queue = save.catch(() => undefined);
    return save;
  };
}
