import {
  type ProviderInstanceId,
  textGeneratorForSelection,
  type UnifiedSettings,
} from "@t3tools/contracts/single-server";
import { useGT } from "gt-react";
import { mergeServerSettings } from "../../hooks/useSettings";
import {
  getCustomModelOptionsByInstance,
  getTextGenerationModelOptionsByInstance,
} from "../../modelSelection";
import {
  applyProviderInstanceSettings,
  deriveProviderInstanceEntries,
  type ProviderInstanceEntry,
} from "../../providerInstances";
import { useServerProviders } from "../../state/environments";
import { useSettingsScope } from "./SettingsScopeContext";
export function useScopedModelDisabledReason(
  settings: UnifiedSettings,
  entries: readonly ProviderInstanceEntry[],
  textGeneration = false,
) {
  const gt = useGT();
  const { target } = useSettingsScope();
  const providers = useServerProviders();
  return (instanceId: ProviderInstanceId, model: string): string | null => {
    const sourceEntry = entries.find((entry) => entry.instanceId === instanceId);
    const shownGenerator = textGeneratorForSelection(settings, instanceId);
    if (target === null) return gt("This model is unavailable.");
    const candidate = target;
    const unavailable = gt("This model is unavailable.");
    const generator = textGeneratorForSelection(candidate.settings, instanceId);
    if (shownGenerator !== undefined || generator !== undefined) {
      // Only the shown environment's model list is loaded; elsewhere it must reach the same API.
      if (
        !generator?.enabled ||
        generator.kind !== shownGenerator?.kind ||
        generator.baseUrl !== shownGenerator.baseUrl
      ) {
        return unavailable;
      }
      return null;
    }

    const entry = applyProviderInstanceSettings(
      deriveProviderInstanceEntries(providers),
      candidate.settings,
      candidate.projectId,
    ).find((option) => option.instanceId === instanceId);
    const optionsForInstance = textGeneration
      ? getTextGenerationModelOptionsByInstance
      : getCustomModelOptionsByInstance;
    const options = optionsForInstance(
      mergeServerSettings(candidate.settings, settings),
      providers,
    ).get(instanceId);
    if (
      !entry?.enabled ||
      !entry.isAvailable ||
      entry.driverKind !== sourceEntry?.driverKind ||
      !options?.some((option) => option.slug === model && !option.isUnavailable)
    ) {
      return unavailable;
    }
    return null;
  };
}
