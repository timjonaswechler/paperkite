import { ProviderInstanceId } from "@t3tools/contracts/single-server";

export interface ProviderSettingsSearch {
  readonly instanceId?: ProviderInstanceId;
}

export function validateProviderSettingsSearch(
  raw: Record<string, unknown>,
): ProviderSettingsSearch {
  return typeof raw.instanceId === "string" && raw.instanceId.trim()
    ? { instanceId: ProviderInstanceId.make(raw.instanceId) }
    : {};
}
