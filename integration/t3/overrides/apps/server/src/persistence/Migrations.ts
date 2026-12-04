import { coreMigrationEntries } from "./CoreMigrationCatalog.ts";
import { nativeOnlyMigrationNames } from "./NativeMigrationManifest.ts";
import { createMigrationRunner } from "./MigrationRunner.ts";
import { reconcileV2PreviewMigration } from "./reconcileV2PreviewMigration.ts";
import PeerLinks from "./Migrations/070_PeerLinks.ts";
import PeerLinkFence from "./Migrations/071_PeerLinkFence.ts";
import WaitingLinkRequestIndex from "./Migrations/072_WaitingLinkRequestIndex.ts";
import Workflows from "./Migrations/110_Workflows.ts";

const nativeOnly = {
  70: PeerLinks,
  71: PeerLinkFence,
  72: WaitingLinkRequestIndex,
  110: Workflows,
};
const binding = createMigrationRunner(
  [
    ...coreMigrationEntries,
    ...nativeOnlyMigrationNames.map(([id, name]) => [id, name, nativeOnly[id]] as const),
  ].toSorted(([a], [b]) => a - b),
  { reconcile: reconcileV2PreviewMigration },
);

export const { migrationManifest, hasPendingMigrations, runMigrations } = binding;
export type { RunMigrationsOptions } from "./MigrationRunner.ts";
