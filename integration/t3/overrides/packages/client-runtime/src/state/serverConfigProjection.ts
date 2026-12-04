import type { ServerConfig } from "@t3tools/contracts";
export {
  applyServerConfigProjection,
  withoutEnvironmentThemes,
  reuseUnchanged,
} from "../core/serverConfigProjection.ts";
export type ServerConfigProjection =
  import("../core/serverConfigProjection.ts").ServerConfigProjection<ServerConfig>;
