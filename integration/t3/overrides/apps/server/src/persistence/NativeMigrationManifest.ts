import { coreMigrationEntries } from "./CoreMigrationCatalog.ts";
import { skippedV2Migrations as skipped } from "./MigrationHistory.ts";

export const nativeOnlyMigrationNames = [
  [70, "PeerLinks"],
  [71, "PeerLinkFence"],
  [72, "WaitingLinkRequestIndex"],
  [110, "Workflows"],
] as const;

export const migrationManifest = [
  ...coreMigrationEntries.map(([id, name]) => [id, name] as const),
  ...nativeOnlyMigrationNames,
].toSorted(([a], [b]) => a - b);

export const skippedV2Migrations = (
  recorded: ReadonlyArray<{ readonly id: number; readonly name: string }>,
  throughId?: number,
) => skipped(migrationManifest, recorded, throughId);
