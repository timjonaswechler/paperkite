import type {
  OrchestrationV2ShellSnapshot,
  OrchestrationV2ThreadDetailSnapshot,
} from "@t3tools/contracts/single-server";
import type { ThreadId } from "@t3tools/contracts";
import type { ServerConfig } from "@t3tools/contracts/single-server";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type * as Option from "effect/Option";
import type { ShellCacheOrigin } from "../../platform/orchestrationCache.ts";
export type { ShellCacheOrigin };
export interface CachedShellSnapshot extends OrchestrationV2ShellSnapshot {
  readonly origin?: ShellCacheOrigin;
}
export interface CacheError {
  readonly message: string;
}
export class ServerCacheStore extends Context.Service<
  ServerCacheStore,
  {
    readonly loadShell: () => Effect.Effect<Option.Option<CachedShellSnapshot>, CacheError>;
    readonly saveShell: (
      snapshot: OrchestrationV2ShellSnapshot,
      origin?: ShellCacheOrigin,
    ) => Effect.Effect<void, CacheError>;
    readonly loadThread: (
      threadId: ThreadId,
    ) => Effect.Effect<Option.Option<OrchestrationV2ThreadDetailSnapshot>, CacheError>;
    readonly saveThread: (
      snapshot: OrchestrationV2ThreadDetailSnapshot,
    ) => Effect.Effect<void, CacheError>;
    readonly removeThread: (threadId: ThreadId) => Effect.Effect<void, CacheError>;
    readonly loadServerConfig: () => Effect.Effect<Option.Option<ServerConfig>, CacheError>;
    readonly saveServerConfig: (config: ServerConfig) => Effect.Effect<void, CacheError>;
  }
>()("@t3tools/client-runtime/single-server/platform/persistence/ServerCacheStore") {}
