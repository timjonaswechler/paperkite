import { createFileRoute } from "@tanstack/react-router";
import { ProviderSettingsPanel } from "../components/settings/ProviderSettingsPanel";
import { useSettingsScope } from "../components/settings/SettingsScopeContext";
import { validateProviderSettingsSearch } from "../components/settings/providerSettingsSearch";

function SettingsProviders() {
  const { instanceId } = Route.useSearch();
  const { scope } = useSettingsScope();
  return (
    <ProviderSettingsPanel
      {...(instanceId === undefined ? {} : { instanceId })}
      projectIds={scope.kind === "project" ? [scope.project.id] : []}
    />
  );
}
export const Route = createFileRoute("/_chat/settings/providers")({
  validateSearch: validateProviderSettingsSearch,
  component: SettingsProviders,
});
