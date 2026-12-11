import type { ProviderInstanceId, ServerProvider } from "@t3tools/contracts/single-server";
import type { Atom } from "effect/reactivity";
import type { AtomCommand } from "../core/atomRuntime.ts";
import {
  createProviderWorkspaceSnapshotRefreshAtomFamilyCore,
  type WorkspaceSnapshotRefreshTarget,
} from "../core/providerSkills.ts";
export * from "../core/providerSkills.ts";

interface RefreshInput {
  readonly instanceId: ProviderInstanceId;
  readonly cwd: string;
}
export function createProviderWorkspaceSnapshotRefreshAtomFamily(input: {
  readonly providers: Atom.Atom<ReadonlyArray<ServerProvider> | null>;
  readonly refreshProviders: AtomCommand<
    RefreshInput,
    { readonly providers: ReadonlyArray<ServerProvider> },
    unknown
  >;
}) {
  const family = createProviderWorkspaceSnapshotRefreshAtomFamilyCore<
    WorkspaceSnapshotRefreshTarget,
    RefreshInput
  >({
    providers: () => input.providers,
    refreshProviders: input.refreshProviders,
    refreshInput: (target) => ({ instanceId: target.instanceId, cwd: target.cwd }),
    key: (target) => JSON.stringify([target.instanceId, target.cwd]),
  });
  return (target: WorkspaceSnapshotRefreshTarget) =>
    family({ instanceId: target.instanceId, cwd: target.cwd });
}
