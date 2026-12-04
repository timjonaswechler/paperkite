import { AuthEnvironmentMaintainScope } from "@t3tools/contracts/single-server";

import { isLocalEnvironmentDisabled } from "~/localEnvironment";

import { useServer } from "~/state/environments";

import { useServerScope } from "~/state/session";

import {
  filterAvailableSettingsSearchItems,
  getThreadAutoSettlementSearchAvailability,
} from "./settingsSearch";
/** Any environment whose server enables secret providers; gates the Secrets page, nav and search. */
export function useHasSecretProvidersEnvironment() {
  const currentServer = useServer();
  return currentServer.serverConfig?.featureFlags?.secretProviders === true;
}
export function useAvailableSettingsSearchItems() {
  const currentServer = useServer();
  // Explicit booleans keep flags out of the filter cache so environment updates do not rebuild the list.
  const hasEnvironment = currentServer.serverConfig !== null;
  const hasProviderSettingsEnvironment =
    currentServer.connection.phase === "connected" && hasEnvironment;
  const hasFastWorktreeCheckoutEnvironment = false;
  const hasAgentFeedbackEnvironment =
    hasProviderSettingsEnvironment &&
    currentServer.serverConfig?.environment.capabilities.agentFeedback === true;
  const hasTextGeneratorsEnvironment =
    hasEnvironment &&
    currentServer.serverConfig?.managedPolicy?.limits?.providers?.allowedDrivers === undefined;
  const hasSecretProvidersEnvironment = useHasSecretProvidersEnvironment();
  const hasThreadAutoSettlement =
    getThreadAutoSettlementSearchAvailability(currentServer).available;
  const canMaintain = useServerScope(AuthEnvironmentMaintainScope);
  const localEnvironmentDisabled = isLocalEnvironmentDisabled() === true;
  const canManageLocalBackend = !localEnvironmentDisabled && canMaintain;
  const wslSettingsRowVisible = false;
  return filterAvailableSettingsSearchItems({
    localEnvironmentDisabled,
    hasCloudPublicConfig: false,
    hasEnvironment,
    hasProviderSettingsEnvironment,
    canManageLocalBackend,
    isWslSettingsRowVisible: wslSettingsRowVisible,
    hasThreadAutoSettlement,
    managedTunnelActive: false,
    hasPeerLinkHost: false,
    hasFastWorktreeCheckoutEnvironment,
    hasAgentFeedbackEnvironment,
    hasTextGeneratorsEnvironment,
    hasPrimaryEnvironment: hasEnvironment,
    hasSecretProvidersEnvironment,
  });
}
