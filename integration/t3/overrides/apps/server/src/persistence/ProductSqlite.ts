import * as ProductMigrations from "./ProductMigrations.ts";
import { createSqlitePersistence } from "./SqliteCore.ts";

// The product opens only its fresh format namespace and has no legacy import/cleanup initializer.
const binding = createSqlitePersistence({
  hasPendingMigrations: ProductMigrations.hasPendingMigrations,
  runMigrations: ProductMigrations.runMigrations,
});
export const { layerMemory, layerConfig } = binding;
export { ServerOwnsDatabaseError } from "./SqliteCore.ts";
