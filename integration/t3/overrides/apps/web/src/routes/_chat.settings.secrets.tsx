import { createFileRoute, Navigate } from "@tanstack/react-router";

import { SecretsSettingsPanel } from "../components/settings/SecretsSettings";
import { useHasSecretProvidersEnvironment } from "../components/settings/useAvailableSettingsSearchItems";
import { useAtomValue } from "@effect/atom-react";
import { serverConfigAtom } from "../state/server";

export const Route = createFileRoute("/_chat/settings/secrets")({
  component: SecretsSettingsRoute,
});

function SecretsSettingsRoute() {
  const enabled = useHasSecretProvidersEnvironment();
  const config = useAtomValue(serverConfigAtom);
  if (!enabled && config !== null) return <Navigate to="/settings/general" replace />;
  return <SecretsSettingsPanel />;
}
