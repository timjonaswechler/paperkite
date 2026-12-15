import {
  AuthSettingsWriteScope,
  DEFAULT_SERVER_SETTINGS,
  requiredScopesForServerSettingsPatch,
  type ClientSettingsPatch,
  type ProjectScopedServerSettingKey,
  type ServerSettings,
  type UnifiedSettings,
} from "@t3tools/contracts/single-server";
import { persistClientSettingsPatch, useMergedSettings } from "../../hooks/useSettings";

import { appAtomRegistry } from "../../rpc/atomRegistry";

import { readServer } from "../../state/environments";
import { server } from "../../state/server";
import { readServerScope, useServerScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { toastManager } from "../ui/toast";
import { msg } from "gt-react";
import { m } from "~/i18n/messages";
import { useOptionalSettingsScope, useSettingsScope } from "./SettingsScopeContext";
import {
  createScopedSettingsWriter,
  pendingScopedWritesAtom,
  planProjectOverridesClear,
  planScopedSettingsClear,
  planScopedSettingsPatch,
  scopedSettingsSource,
  settlePendingScopedWrites,
  type ProjectOverrideEntry,
  type ScopedSettingsPatch,
  type ScopedSettingsPlan,
} from "./scopedSettings";
const readSettings = () => readServer()?.serverConfig?.settings ?? null;
const write = createScopedSettingsWriter(readSettings);
export function useScopedSettings<T = UnifiedSettings>(
  selector?: (settings: UnifiedSettings) => T,
): T {
  const { target } = useSettingsScope();
  return useMergedSettings(target?.settings ?? DEFAULT_SERVER_SETTINGS, selector);
}
export function useScopedSettingsMixed(_keys: readonly (keyof ServerSettings)[]): boolean {
  useSettingsScope();
  return false;
}
export function useScopedSettingSource(keys: readonly (keyof ServerSettings)[]) {
  return scopedSettingsSource(useSettingsScope().target, keys);
}
function useRunScopedPlan() {
  const persist = useAtomCommand(server.updateSettings, { reportFailure: false });
  return (
    planner: (settings: ServerSettings | null) => ScopedSettingsPlan,
    onFailed?: () => void,
  ) => {
    void write(
      planner,
      async (request) => {
        const missing = requiredScopesForServerSettingsPatch(request.patch).some(
          (scope) => !readServerScope(scope),
        );
        if (missing) return { _tag: "Failure" as const };
        const save = {};
        appAtomRegistry.update(pendingScopedWritesAtom, (writes) => [
          ...writes,
          { save, patch: request.patch },
        ]);
        const settle = (saved?: ServerSettings) =>
          appAtomRegistry.update(pendingScopedWritesAtom, (writes) =>
            settlePendingScopedWrites(writes, save, readSettings(), saved),
          );
        return persist(request).then(
          (result) => {
            settle(result._tag === "Success" ? result.value : undefined);
            return result;
          },
          (error: unknown) => {
            settle();
            throw error;
          },
        );
      },
      persistClientSettingsPatch,
    )
      .then((result) => {
        if (!result.saved) {
          onFailed?.();
          toastManager.add({ type: "error", title: result.message ?? m(msg("Setting not saved")) });
        }
      })
      .catch((error: unknown) => {
        onFailed?.();
        toastManager.add({
          type: "error",
          title: m(msg("Setting not saved")),
          description: error instanceof Error ? error.message : undefined,
        });
      });
  };
}
export function useUpdateBrowserPreferences() {
  const { scope } = useSettingsScope();
  const run = useRunScopedPlan();
  return (patch: ClientSettingsPatch) =>
    run((settings) => planScopedSettingsPatch(scope, settings, patch, { deviceOnly: true }));
}
export function useUpdateScopedSettings() {
  const { scope, deviceOnly } = useSettingsScope();
  const run = useRunScopedPlan();
  return (patch: ScopedSettingsPatch, options?: { readonly onFailed?: () => void }) =>
    run(
      (settings) => planScopedSettingsPatch(scope, settings, patch, { deviceOnly }),
      options?.onFailed,
    );
}
export function useClearScopedSettings() {
  const context = useOptionalSettingsScope();
  const run = useRunScopedPlan();
  return (keys: readonly ProjectScopedServerSettingKey[]) => {
    if (context) run((settings) => planScopedSettingsClear(context.scope, settings, keys));
  };
}
export function useClearProjectOverrides() {
  const context = useOptionalSettingsScope();
  const run = useRunScopedPlan();
  return (
    entries: readonly ProjectOverrideEntry[],
    keys: readonly ProjectScopedServerSettingKey[],
  ) => {
    if (context) run((settings) => planProjectOverridesClear(settings, entries, keys));
  };
}
export function useScopedSettingsWriteAllowed() {
  const { connected, scope } = useSettingsScope();
  return useServerScope(AuthSettingsWriteScope) && connected && scope.kind !== "unavailable";
}
