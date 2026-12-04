import {
  OrchestrationV2ShellSnapshot,
  OrchestrationV2ShellResumable,
  OrchestrationV2ThreadBoundedSnapshot,
  OrchestrationV2ThreadHistoryPage,
} from "@t3tools/contracts/single-server";
import {
  ORCHESTRATION_PROTOCOL_HEADER,
  ORCHESTRATION_PROTOCOL_VERSION_TEXT,
  type ThreadId,
} from "@t3tools/contracts";
import { boundedSnapshotProjection } from "@t3tools/shared/orchestrationV2BoundedSnapshot";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest } from "effect/http";
import type { PreparedConnection } from "../model.ts";
import type { OrchestrationV2ThreadDetailSnapshot } from "@t3tools/contracts/single-server";
export interface ShellSnapshotOptions {
  readonly omitIdleSubagents?: boolean;
  readonly omitOlderSettled?: boolean;
  readonly resumeFrom?: number;
}
export type ShellHttpAnswer =
  | (OrchestrationV2ShellSnapshot & { readonly projectIdentities?: string })
  | OrchestrationV2ShellResumable;
export type ThreadSnapshotLoadResult =
  | {
      readonly _tag: "present";
      readonly snapshot: OrchestrationV2ThreadDetailSnapshot;
      readonly history?: {
        readonly historyCursor: string | null;
        readonly hasMoreHistory: boolean;
        readonly latestLocalTurnOrdinal?: number | null;
      };
    }
  | { readonly _tag: "missing" }
  | { readonly _tag: "unavailable" };
export class ThreadHistoryRequestError extends Schema.TaggedError<ThreadHistoryRequestError>()(
  "ServerThreadHistoryRequestError",
  { status: Schema.Number },
) {
  override get message(): string {
    return `History request failed (${this.status}).`;
  }
}
const decodeBoundedSnapshot = Schema.decodeUnknownEffect(
  Schema.toCodecJson(OrchestrationV2ThreadBoundedSnapshot),
);
const decodeShellSnapshot = Schema.decodeUnknownEffect(
  Schema.toCodecJson(OrchestrationV2ShellSnapshot),
);
const decodeHistoryPage = Schema.decodeUnknownEffect(
  Schema.toCodecJson(OrchestrationV2ThreadHistoryPage),
);
const isShellResumable = Schema.is(OrchestrationV2ShellResumable);
const get = Effect.fn("ServerSnapshot.get")(function* (
  prepared: PreparedConnection,
  path: string,
  query: Record<string, string> = {},
) {
  const client = yield* HttpClient.HttpClient;
  const url = new URL(path, `${prepared.httpUrl.replace(/\/$/, "")}/`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return yield* client
    .execute(
      HttpClientRequest.get(url, {
        headers: { [ORCHESTRATION_PROTOCOL_HEADER]: ORCHESTRATION_PROTOCOL_VERSION_TEXT },
      }),
    )
    .pipe(Effect.timeout("20 seconds"));
});
export class ThreadSnapshotLoader extends Context.Service<
  ThreadSnapshotLoader,
  {
    readonly load: (
      prepared: PreparedConnection,
      threadId: ThreadId,
    ) => Effect.Effect<ThreadSnapshotLoadResult>;
  }
>()("@t3tools/client-runtime/single-server/state/snapshotHttp/ThreadSnapshotLoader") {}
export class ShellSnapshotLoader extends Context.Service<
  ShellSnapshotLoader,
  {
    readonly load: (
      prepared: PreparedConnection,
      options?: ShellSnapshotOptions,
    ) => Effect.Effect<Option.Option<ShellHttpAnswer>>;
  }
>()("@t3tools/client-runtime/single-server/state/snapshotHttp/ShellSnapshotLoader") {}
export const boundedThreadSnapshotLayer = Layer.effect(
  ThreadSnapshotLoader,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    return ThreadSnapshotLoader.of({
      load: Effect.fn("ServerThreadSnapshotLoader.load")((prepared, threadId) =>
        Effect.gen(function* () {
          const response = yield* get(
            prepared,
            `api/orchestration/threads/${encodeURIComponent(threadId)}/bounded`,
            { compactTurnItems: "1", dedupeBodies: "1", compactIds: "1", deferWork: "1" },
          );
          if (response.status === 404) return { _tag: "missing" } as const;
          if (response.status !== 200) return { _tag: "unavailable" } as const;
          const bounded = yield* response.json.pipe(Effect.flatMap(decodeBoundedSnapshot));
          return {
            _tag: "present",
            snapshot: {
              snapshotSequence: bounded.snapshotSequence,
              projection: boundedSnapshotProjection(bounded),
              latestLocalTurnOrdinal: bounded.latestLocalTurnOrdinal,
            },
            history: {
              historyCursor: bounded.historyCursor,
              hasMoreHistory: bounded.hasMoreHistory,
              latestLocalTurnOrdinal: bounded.latestLocalTurnOrdinal,
            },
          } as const;
        }).pipe(
          Effect.provideService(HttpClient.HttpClient, client),
          Effect.catchCause(() => Effect.succeed({ _tag: "unavailable" } as const)),
        ),
      ),
    });
  }),
);
export const shellSnapshotLayer = Layer.effect(
  ShellSnapshotLoader,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    return ShellSnapshotLoader.of({
      load: Effect.fn("ServerShellSnapshotLoader.load")((prepared, options = {}) =>
        Effect.gen(function* () {
          const query = {
            ...(options.omitIdleSubagents ? { omitIdleSubagents: "1" } : {}),
            ...(options.omitOlderSettled ? { omitOlderSettled: "1" } : {}),
            ...(options.resumeFrom === undefined ? {} : { resumeFrom: String(options.resumeFrom) }),
          };
          const response = yield* get(prepared, "api/orchestration/shell", query);
          if (response.status !== 200) return Option.none<ShellHttpAnswer>();
          const json = yield* response.json;
          if (isShellResumable(json)) return Option.some<ShellHttpAnswer>(json);
          return yield* decodeShellSnapshot(json).pipe(Effect.map(Option.some<ShellHttpAnswer>));
        }).pipe(
          Effect.provideService(HttpClient.HttpClient, client),
          Effect.catchCause(() => Effect.succeed(Option.none<ShellHttpAnswer>())),
        ),
      ),
    });
  }),
);
export const fetchThreadHistoryPage = Effect.fn("ServerSnapshot.history")(function* (input: {
  readonly prepared: PreparedConnection;
  readonly threadId: ThreadId;
  readonly cursor: string;
  readonly throughEntryId?: string | undefined;
  readonly view?: "conversation" | "activity" | "work" | undefined;
}) {
  const response = yield* get(
    input.prepared,
    `api/orchestration/threads/${encodeURIComponent(input.threadId)}/history`,
    {
      cursor: input.cursor,
      compactIds: "1",
      ...(input.throughEntryId === undefined
        ? { deferWork: "1" }
        : { throughEntryId: input.throughEntryId }),
      ...(input.view === undefined ? {} : { view: input.view }),
    },
  );
  if (response.status !== 200)
    return yield* new ThreadHistoryRequestError({ status: response.status });
  return yield* response.json.pipe(Effect.flatMap(decodeHistoryPage));
});
