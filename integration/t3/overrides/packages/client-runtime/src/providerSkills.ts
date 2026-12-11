import type { EnvironmentId, ProviderInstanceId, ServerProvider } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";
import type { AtomCommand } from "./core/atomRuntime.ts";
import { createProviderWorkspaceSnapshotRefreshAtomFamilyCore } from "./core/providerSkills.ts";
export * from "./core/providerSkills.ts";

interface ProviderWorkspaceSnapshotRefreshTarget {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly cwd: string;
}
type RefreshInput = {
  readonly environmentId: EnvironmentId;
  readonly input: { readonly instanceId: ProviderInstanceId; readonly cwd: string };
};

export function createProviderWorkspaceSnapshotRefreshAtomFamily(input: {
  readonly providers: (
    environmentId: EnvironmentId,
  ) => Atom.Atom<ReadonlyArray<ServerProvider> | null>;
  readonly refreshProviders: AtomCommand<
    {
      readonly environmentId: EnvironmentId;
      readonly input: { readonly instanceId: ProviderInstanceId; readonly cwd: string };
    },
    { readonly providers: ReadonlyArray<ServerProvider> },
    unknown
  >;
}) {
  const family = createProviderWorkspaceSnapshotRefreshAtomFamilyCore<
    ProviderWorkspaceSnapshotRefreshTarget,
    RefreshInput
  >({
    providers: (target) => input.providers(target.environmentId),
    refreshProviders: input.refreshProviders,
    refreshInput: (target) => ({
      environmentId: target.environmentId,
      input: { instanceId: target.instanceId, cwd: target.cwd },
    }),
    key: (target) => JSON.stringify([target.environmentId, target.instanceId, target.cwd]),
  });
  return (target: ProviderWorkspaceSnapshotRefreshTarget) =>
    family({ environmentId: target.environmentId, instanceId: target.instanceId, cwd: target.cwd });
}
