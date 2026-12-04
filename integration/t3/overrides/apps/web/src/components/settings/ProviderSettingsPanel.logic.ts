import type { ConnectionState } from "@t3tools/client-runtime/single-server/connection";
import {
  type ProjectId,
  type ProjectSettingsOverrides,
  type ProviderInstanceId,
  type ServerSettings,
} from "@t3tools/contracts/single-server";

export type ProviderEnvironmentAccess =
  | {
      readonly kind: "editable";
    }
  | {
      readonly kind: "loading";
      readonly reason: "config" | "permissions";
    }
  | {
      readonly kind: "read-only";
    }
  | {
      readonly kind: "unavailable";
    }
  | {
      readonly kind: "error";
    };
export type ProviderOperateAccess = "granted" | "denied" | "pending";
export function resolveRemoteOperateAccess(input: {
  readonly session: { readonly mode: "unsafe-no-auth"; readonly connected: boolean } | null;
  readonly isPending: boolean;
  readonly hasError: boolean;
}): ProviderOperateAccess {
  if (input.hasError) return "denied";
  if (input.session === null) return input.isPending ? "pending" : "denied";
  return input.session.connected ? "granted" : "pending";
}
/** Send providerInstances even when empty; omission preserves the stored map for older clients. */
export function buildProviderInstanceOverridePatch(
  settings: Pick<ServerSettings, "projectSettingsOverrides">,
  projectIds: readonly ProjectId[],
  instanceId: ProviderInstanceId,
  value: boolean | undefined,
): Record<ProjectId, ProjectSettingsOverrides | null> {
  const patch: Record<ProjectId, ProjectSettingsOverrides | null> = {};
  for (const projectId of projectIds) {
    const current = settings.projectSettingsOverrides[projectId];
    const instances = { ...current?.providerInstances };
    const instance = { ...instances[instanceId] };
    if (value === undefined) delete instance.enabled;
    else instance.enabled = value;
    if (Object.keys(instance).length > 0) instances[instanceId] = instance;
    else delete instances[instanceId];
    const { providerInstances: _omit, ...rest } = current ?? {};
    const nextEntry: ProjectSettingsOverrides = { ...rest, providerInstances: instances };
    patch[projectId] =
      Object.keys(rest).length === 0 && Object.keys(instances).length === 0 ? null : nextEntry;
  }
  return patch;
}
export function classifyProviderEnvironmentAccess(input: {
  readonly connectionPhase: ConnectionState["phase"];
  readonly hasServerConfig: boolean;
  readonly operateAccess: ProviderOperateAccess;
}): ProviderEnvironmentAccess {
  if (input.connectionPhase === "blocked") {
    return { kind: "error" };
  }
  if (input.connectionPhase !== "connected") {
    return { kind: "unavailable" };
  }
  if (!input.hasServerConfig) {
    return { kind: "loading", reason: "config" };
  }
  if (input.operateAccess === "pending") {
    return { kind: "loading", reason: "permissions" };
  }
  if (input.operateAccess === "denied") {
    return { kind: "read-only" };
  }
  return { kind: "editable" };
}
