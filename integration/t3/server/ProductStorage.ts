import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as ServerConfig from "../../config.ts";

// This is the physical root of app-managed state, tools and caches, never the process HOME.
export const baseDirectory = Effect.fn("ProductStorage.baseDirectory")(function* (baseDir: string) {
  return (yield* Path.Path).join(baseDir, "single-server-v2");
});

// A format namespace, not a server identity. Older data, settings, credentials and migration
// candidates stay outside the product's storage root and are never imported or cleaned up.
export const derivePaths = Effect.fn("ProductStorage.derivePaths")(function* (
  baseDir: string,
  devUrl: ServerConfig.ServerConfig["Service"]["devUrl"],
  options: ServerConfig.DeriveServerPathsOptions = {},
) {
  return yield* ServerConfig.deriveServerPaths(yield* baseDirectory(baseDir), devUrl, options);
});
