import {
  OrchestrationV2ShellSnapshotJson,
  OrchestrationV2ThreadDetailSnapshot,
  OrchestrationV2ThreadProjectionJson,
  OrchestrationV2ThreadShellJson,
  ServerConfig,
} from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const CacheOrigin = Schema.Struct({
  serverVersion: Schema.String,
  databaseMigration: Schema.NullOr(Schema.Int),
  omitIdleSubagents: Schema.Boolean,
  omitOlderSettled: Schema.Boolean,
  snapshotAt: Schema.Number,
});
export const StoredShell = Schema.Struct({
  version: Schema.Literal(1),
  snapshot: OrchestrationV2ShellSnapshotJson,
  origin: Schema.optionalKey(CacheOrigin),
});
export const StoredThread = Schema.Struct({
  version: Schema.Literal(1),
  snapshot: OrchestrationV2ThreadDetailSnapshot.mapFields((fields) => ({
    ...fields,
    projection: OrchestrationV2ThreadProjectionJson,
  })),
});
export const StoredConfig = Schema.Struct({ version: Schema.Literal(1), config: ServerConfig });
export const decodeShell = Schema.decodeUnknownEffect(Schema.fromJsonString(StoredShell));
export const decodeThread = Schema.decodeUnknownEffect(Schema.fromJsonString(StoredThread));
export const decodeConfig = Schema.decodeUnknownEffect(Schema.fromJsonString(StoredConfig));
export const encodeConfig = Schema.encodeEffect(Schema.fromJsonString(StoredConfig));
const MAX_THREAD_JSON_LENGTH = 4 * 1024 * 1024;
// A real clock suspension lets browser input run between encoding batches, not just other fibers.
const yieldToHost = Effect.sleep("1 millis");

function rowEncoder<A extends object>(
  schema: Schema.Codec<ReadonlyArray<A>, ReadonlyArray<unknown>>,
) {
  const cache = new WeakMap<A, { readonly value: unknown; readonly length: number }>();
  const encode = Schema.encodeEffect(schema);
  return Effect.fnUntraced(function* (
    rows: ReadonlyArray<A>,
    maxLength = Number.POSITIVE_INFINITY,
  ) {
    let length = 0;
    let pending: A[] = [];
    const flush = Effect.gen(function* () {
      const encoded = yield* encode(pending);
      encoded.forEach((value, index) => {
        const rowLength = JSON.stringify(value).length;
        cache.set(pending[index]!, { value, length: rowLength });
        length += rowLength;
      });
      pending = [];
      yield* yieldToHost;
    });
    const values: unknown[] = [];
    for (const row of rows) {
      const cached = cache.get(row);
      if (cached === undefined) pending.push(row);
      else length += cached.length;
      if (pending.length === 32) yield* flush;
      if (length > maxLength) return Option.none<ReadonlyArray<unknown>>();
    }
    if (pending.length > 0) yield* flush;
    for (const row of rows) {
      const encoded = cache.get(row)!;
      if (length > maxLength) return Option.none<ReadonlyArray<unknown>>();
      values.push(encoded.value);
    }
    return Option.some(values);
  });
}

export function makeCacheEncoders() {
  const shellRows = rowEncoder(Schema.Array(OrchestrationV2ThreadShellJson));
  const turnRows = rowEncoder(OrchestrationV2ThreadProjectionJson.fields.turnItems);
  const visibleRows = rowEncoder(OrchestrationV2ThreadProjectionJson.fields.visibleTurnItems);
  const encodedRows = Schema.Array(Schema.Unknown);
  const shellEnvelope = Schema.encodeEffect(
    Schema.fromJsonString(
      StoredShell.mapFields((fields) => ({
        ...fields,
        snapshot: fields.snapshot.mapFields((snapshot) => ({
          ...snapshot,
          threads: encodedRows,
          archivedThreads: encodedRows,
        })),
      })),
    ),
  );
  const threadEnvelope = Schema.encodeEffect(
    Schema.fromJsonString(
      StoredThread.mapFields((fields) => ({
        ...fields,
        snapshot: fields.snapshot.mapFields((snapshot) => ({
          ...snapshot,
          projection: snapshot.projection.mapFields((projection) => ({
            ...projection,
            turnItems: encodedRows,
            visibleTurnItems: encodedRows,
          })),
        })),
      })),
    ),
  );
  return {
    shell: Effect.fnUntraced(function* (stored: typeof StoredShell.Type) {
      const threads = Option.getOrThrow(yield* shellRows(stored.snapshot.threads));
      const archivedThreads = Option.getOrThrow(yield* shellRows(stored.snapshot.archivedThreads));
      return yield* shellEnvelope({
        ...stored,
        snapshot: { ...stored.snapshot, threads, archivedThreads },
      });
    }),
    thread: Effect.fnUntraced(function* (stored: typeof StoredThread.Type) {
      const projection = stored.snapshot.projection;
      const turnItems = yield* turnRows(projection.turnItems, MAX_THREAD_JSON_LENGTH);
      if (Option.isNone(turnItems)) return Option.none<string>();
      const visibleTurnItems = yield* visibleRows(
        projection.visibleTurnItems,
        MAX_THREAD_JSON_LENGTH,
      );
      if (Option.isNone(visibleTurnItems)) return Option.none<string>();
      const raw = yield* threadEnvelope({
        ...stored,
        snapshot: {
          ...stored.snapshot,
          projection: {
            ...projection,
            turnItems: turnItems.value,
            visibleTurnItems: visibleTurnItems.value,
          },
        },
      });
      return raw.length <= MAX_THREAD_JSON_LENGTH ? Option.some(raw) : Option.none<string>();
    }),
  };
}
