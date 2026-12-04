import type { SearchMiddleware } from "@tanstack/react-router";
import { validateSettingsScopeSearch, type SettingsScopeSearch } from "./settingsScope";
export const validateSettingsRouteSearch = validateSettingsScopeSearch;
const SCOPE_INPUT_KEYS = [
  "project",
  "unsupportedScope",
  "machine",
  "checkout",
  "environmentId",
] as const;

export const retainSettingsScope: SearchMiddleware<SettingsScopeSearch> = ({ search, next }) => {
  const result = next(search);
  if (SCOPE_INPUT_KEYS.some((key) => Object.hasOwn(result, key))) {
    const childSearch = { ...result };
    for (const key of SCOPE_INPUT_KEYS) Reflect.deleteProperty(childSearch, key);
    return { ...childSearch, ...validateSettingsScopeSearch({ ...result }) };
  }
  return { ...validateSettingsScopeSearch({ ...search }), ...result };
};
