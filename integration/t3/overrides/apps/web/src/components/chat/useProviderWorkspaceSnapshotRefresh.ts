import { type ProviderInstanceId } from "@t3tools/contracts/single-server";
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import {
  createProviderWorkspaceSnapshotRefreshAtomFamily,
  isProviderWorkspaceSnapshotScanning,
  type ProviderWorkspaceSnapshotRefreshState,
} from "@t3tools/client-runtime/single-server/provider-skills";
import { Atom } from "effect/reactivity";
import { server } from "../../state/server";
const providerWorkspaceSnapshotRefresh = createProviderWorkspaceSnapshotRefreshAtomFamily({
  providers: server.providersValueAtom,
  refreshProviders: server.refreshProviders,
});
const idleRefreshAtom: Atom.Atom<ProviderWorkspaceSnapshotRefreshState | undefined> = Atom.make<
  ProviderWorkspaceSnapshotRefreshState | undefined
>(undefined).pipe(Atom.withLabel("provider-workspace-snapshot-refresh:idle"));

/**
 * Keeps a provider's workspace snapshot fresh for the composer's cwd while
 * mounted. Returns a check to run when the user types, and whether the cwd's
 * skills are still being scanned.
 */
export function useProviderWorkspaceSnapshotRefresh(input: {
  readonly gitCwd: string | null;
  readonly instanceId: ProviderInstanceId | undefined;
}): {
  readonly refresh: () => void;
  readonly scanning: boolean;
} {
  const { gitCwd, instanceId } = input;
  const atom =
    gitCwd && instanceId
      ? providerWorkspaceSnapshotRefresh({
          instanceId,
          cwd: gitCwd,
        })
      : idleRefreshAtom;
  return {
    refresh: useAtomRefresh(atom),
    scanning: isProviderWorkspaceSnapshotScanning(useAtomValue(atom)),
  };
}
