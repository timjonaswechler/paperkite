import { AuthDiagnosticsReadScope } from "@t3tools/contracts/single-server";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { TelemetryExportSettings } from "../components/settings/TelemetryExportSettings";
import { SettingsPageContainer } from "../components/settings/settingsLayout";
import { useServerScope } from "../state/session";

function ExportSettings() {
  const allowed = useServerScope(AuthDiagnosticsReadScope);
  return <SettingsPageContainer>{allowed && <TelemetryExportSettings />}</SettingsPageContainer>;
}

export const Route = createFileRoute("/_chat/settings/diagnostics")({
  beforeLoad: ({ location }) => {
    if (location.hash !== "telemetry-export")
      throw redirect({ to: "/settings/maintenance", replace: true });
  },
  component: ExportSettings,
});
