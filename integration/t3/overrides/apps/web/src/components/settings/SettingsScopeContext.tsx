import { useAtomValue } from "@effect/atom-react";
import { T3_PROJECT_FILE_NAME } from "@t3tools/contracts/single-server";
import { parseT3ProjectFile } from "@t3tools/shared/t3ProjectFile";

import { AsyncResult } from "effect/reactivity";
import { useMessages } from "gt-react";
import { createContext, type ReactNode, useContext } from "react";
import { useServer } from "../../state/environments";
import { getProjectFileQueryAtom, optimisticFileAtom } from "../files/projectFilesQueryState";
import {
  applyPendingScopedWrites,
  pendingScopedWritesAtom,
  resolveScopedSettingsTarget,
} from "./scopedSettings";
import { type SettingsScopeSearch } from "./settingsScope";
import { resolveSingleServerSettingsScope } from "./singleServerSettingsScope";
import { useSettingsProjectGroups } from "./useSettingsProjectGroups";

function useResolvedSettingsScope(search: SettingsScopeSearch) {
  const groups = useSettingsProjectGroups();
  const server = useServer();
  const m = useMessages();
  const scope = resolveSingleServerSettingsScope(search, groups, m);
  const workspaceRoot = scope.kind === "project" ? scope.project.workspaceRoot : null;
  const query = useAtomValue(getProjectFileQueryAtom(workspaceRoot, T3_PROJECT_FILE_NAME));
  const optimistic = useAtomValue(optimisticFileAtom(workspaceRoot, T3_PROJECT_FILE_NAME));
  const data = optimistic?.data ?? AsyncResult.getOrElse(query, () => null);
  const projectFile = query.waiting
    ? undefined
    : data === null || !data.exists || data.truncated
      ? null
      : parseT3ProjectFile(data.contents);
  const pendingWrites = useAtomValue(pendingScopedWritesAtom);
  const settings = server?.serverConfig?.settings;
  const target = resolveScopedSettingsTarget(
    scope,
    settings ? applyPendingScopedWrites(settings, pendingWrites) : null,
    projectFile,
  );
  const connected = server?.connection.phase === "connected" && settings !== undefined;
  return { scope, groups, search, server, connected, target };
}
const SettingsScopeContext = createContext<
  | (ReturnType<typeof useResolvedSettingsScope> & {
      deviceOnly: boolean;
      selectScope: (next: SettingsScopeSearch) => void;
    })
  | null
>(null);
export function SettingsScopeProvider({
  search,
  onChange,
  children,
  deviceOnly = false,
}: {
  deviceOnly?: boolean;
  search: SettingsScopeSearch;
  onChange: (next: SettingsScopeSearch) => void;
  children: ReactNode;
}) {
  const resolved = useResolvedSettingsScope(search);
  return (
    <SettingsScopeContext value={{ ...resolved, deviceOnly, selectScope: onChange }}>
      {children}
    </SettingsScopeContext>
  );
}
export function useOptionalSettingsScope() {
  return useContext(SettingsScopeContext);
}

export function useSettingsScope() {
  const scope = useOptionalSettingsScope();
  if (scope === null) throw new Error("Settings scope must be read inside SettingsScopeProvider.");
  return scope;
}
