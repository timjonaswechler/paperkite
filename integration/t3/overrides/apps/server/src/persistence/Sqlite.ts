import * as Migrations from "./Migrations.ts";
import { initializeV2Database } from "./initializeV2Database.ts";
import { createSqlitePersistence } from "./SqliteCore.ts";

const binding = createSqlitePersistence(
  {
    hasPendingMigrations: Migrations.hasPendingMigrations,
    runMigrations: Migrations.runMigrations,
  },
  { initialize: initializeV2Database },
);
export const { layerFromPath, layerMemory, layerConfig, layerCliConfig } = binding;
export { ServerOwnsDatabaseError } from "./SqliteCore.ts";
