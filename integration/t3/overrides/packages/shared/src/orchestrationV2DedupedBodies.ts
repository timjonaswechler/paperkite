import {
  OrchestrationV2CheckpointFileSummary,
  type CheckpointId,
  type MessageId,
  type NodeId,
  type OrchestrationV2Checkpoint,
  type OrchestrationV2Subagent,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";

/**
 * For clients that opt in, the server blanks a turn item's body that its record already carries
 * (message text, checkpoint files, a subagent's prompt and result) and marks the field. The client
 * copies the value back from the record. Only a body equal to the record's is blanked, so the
 * restore is exact.
 */
export interface DedupedBodySource {
  readonly messageText: (id: MessageId) => string | undefined;
  readonly checkpointFiles: (id: CheckpointId) => OrchestrationV2Checkpoint["files"] | undefined;
  readonly subagent: (id: NodeId) => WithSubagentBodies | undefined;
}

type MessageBody = Pick<
  Extract<OrchestrationV2TurnItem, { type: "user_message" | "assistant_message" }>,
  "type" | "messageId" | "text" | "textOmitted"
>;
type CheckpointBody = Pick<
  Extract<OrchestrationV2TurnItem, { type: "checkpoint" }>,
  "type" | "checkpointId" | "files" | "filesOmitted"
>;
type SubagentBody = Pick<
  Extract<OrchestrationV2TurnItem, { type: "subagent" }>,
  "type" | "subagentId" | "prompt" | "result" | "promptOmitted" | "resultOmitted"
>;
export type BodyTurnItem =
  | MessageBody
  | CheckpointBody
  | SubagentBody
  | {
      readonly type: Exclude<
        OrchestrationV2TurnItem["type"],
        MessageBody["type"] | CheckpointBody["type"] | SubagentBody["type"]
      >;
    };
export interface BodyProjection {
  readonly thread: { readonly id: import("@t3tools/contracts").ThreadId };
  readonly messages: ReadonlyArray<{ readonly id: MessageId; readonly text: string }>;
  readonly checkpoints: ReadonlyArray<{
    readonly id: CheckpointId;
    readonly files: OrchestrationV2Checkpoint["files"];
  }>;
  readonly subagents: ReadonlyArray<WithSubagentBodies & { readonly id: NodeId }>;
  readonly turnItems: ReadonlyArray<BodyTurnItem>;
  readonly visibleTurnItems: ReadonlyArray<{
    readonly visibility: string;
    readonly sourceThreadId: import("@t3tools/contracts").ThreadId;
    readonly item: BodyTurnItem;
  }>;
}

type SubagentBodies = Pick<OrchestrationV2Subagent, "prompt" | "result">;
type WithSubagentBodies = SubagentBodies & {
  readonly promptOmitted?: true;
  readonly resultOmitted?: true;
};

const sameCheckpointFiles = Schema.toEquivalence(
  Schema.Array(OrchestrationV2CheckpointFileSummary),
);

/** For subagent items and for a repeated `subagent.updated`, whose `previous` was sent earlier. */
export function dedupeSubagentBodies<T extends WithSubagentBodies>(
  value: T,
  previous: SubagentBodies | undefined,
): T {
  const prompt = value.prompt !== "" && previous?.prompt === value.prompt;
  const result = value.result !== null && previous?.result === value.result;
  if (!prompt && !result) return value;
  return {
    ...value,
    ...(prompt ? { prompt: "", promptOmitted: true as const } : {}),
    ...(result ? { result: null, resultOmitted: true as const } : {}),
  };
}

/**
 * A marked body whose record is missing, or whose record field is itself still marked, stays
 * blank and marked; the server only blanks bodies it sent, so either means a server bug.
 */
export function restoreSubagentBodies<T extends WithSubagentBodies>(
  value: T,
  previous: WithSubagentBodies | undefined,
): T {
  if (previous === undefined) return value;
  const prompt = value.promptOmitted === true && previous.promptOmitted !== true;
  const result = value.resultOmitted === true && previous.resultOmitted !== true;
  if (!prompt && !result) return value;
  const { promptOmitted, resultOmitted, ...rest } = value;
  // Dropping both optional markers from `T` and keeping the unrestored one leaves a `T`.
  return {
    ...rest,
    ...(prompt ? { prompt: previous.prompt } : promptOmitted === true ? { promptOmitted } : {}),
    ...(result ? { result: previous.result } : resultOmitted === true ? { resultOmitted } : {}),
  } as T;
}

export function dedupeTurnItemBodies<Item extends BodyTurnItem>(
  item: Item,
  source: DedupedBodySource,
): Item {
  switch (item.type) {
    case "user_message":
    case "assistant_message":
      return item.text !== "" && source.messageText(item.messageId) === item.text
        ? { ...item, text: "", textOmitted: true }
        : item;
    case "checkpoint": {
      const files = source.checkpointFiles(item.checkpointId);
      return item.files.length > 0 && files !== undefined && sameCheckpointFiles(files, item.files)
        ? { ...item, files: [], filesOmitted: true }
        : item;
    }
    case "subagent": {
      const bodies = dedupeSubagentBodies(item, source.subagent(item.subagentId));
      return bodies === item ? item : { ...item, ...bodies };
    }
    default:
      return item;
  }
}

export function restoreTurnItemBodies<Item extends BodyTurnItem>(
  item: Item,
  source: DedupedBodySource,
): Item {
  switch (item.type) {
    case "user_message":
    case "assistant_message": {
      const text = item.textOmitted === true ? source.messageText(item.messageId) : undefined;
      if (text === undefined) return item;
      const restored = { ...item, text };
      Reflect.deleteProperty(restored, "textOmitted");
      return restored;
    }
    case "checkpoint": {
      const files =
        item.filesOmitted === true ? source.checkpointFiles(item.checkpointId) : undefined;
      if (files === undefined) return item;
      const restored = { ...item, files };
      Reflect.deleteProperty(restored, "filesOmitted");
      return restored;
    }
    case "subagent": {
      if (item.promptOmitted !== true && item.resultOmitted !== true) return item;
      const bodies = restoreSubagentBodies(item, source.subagent(item.subagentId));
      if (bodies === item) return item;
      const restored = { ...item, prompt: bodies.prompt, result: bodies.result };
      if (bodies.promptOmitted !== true) Reflect.deleteProperty(restored, "promptOmitted");
      if (bodies.resultOmitted !== true) Reflect.deleteProperty(restored, "resultOmitted");
      return restored;
    }
    default:
      return item;
  }
}

/** Builds each index on first lookup, so a snapshot without marked items builds none. */
function snapshotBodySource(projection: BodyProjection): DedupedBodySource {
  let messages: Map<MessageId, string> | undefined;
  let checkpoints: Map<CheckpointId, OrchestrationV2Checkpoint["files"]> | undefined;
  let subagents: Map<NodeId, WithSubagentBodies & { readonly id: NodeId }> | undefined;
  return {
    messageText: (id) =>
      (messages ??= new Map(projection.messages.map((message) => [message.id, message.text]))).get(
        id,
      ),
    checkpointFiles: (id) =>
      (checkpoints ??= new Map(
        projection.checkpoints.map((checkpoint) => [checkpoint.id, checkpoint.files]),
      )).get(id),
    subagent: (id) =>
      (subagents ??= new Map(projection.subagents.map((subagent) => [subagent.id, subagent]))).get(
        id,
      ),
  };
}

/**
 * Inherited rows belong to another thread, whose records this projection lacks. Maps each item
 * once, so an item shared by `visibleTurnItems` and `turnItems` stays one object.
 */
function mapLocalTurnItems<Projection extends BodyProjection>(
  projection: Projection,
  map: <Item extends BodyTurnItem>(item: Item) => Item,
): Projection {
  const mapped = new Map<BodyTurnItem, BodyTurnItem>();
  let changed = false;
  const once = (item: BodyTurnItem) => {
    let next = mapped.get(item);
    if (next === undefined) {
      next = map(item);
      mapped.set(item, next);
      changed ||= next !== item;
    }
    return next;
  };
  const visibleTurnItems = projection.visibleTurnItems.map((row) => {
    if (row.visibility !== "local" && row.sourceThreadId !== projection.thread.id) return row;
    const item = once(row.item);
    return item === row.item ? row : { ...row, item };
  });
  const turnItems = projection.turnItems.map(once);
  return changed ? { ...projection, visibleTurnItems, turnItems } : projection;
}

export function dedupeSnapshotBodies<Projection extends BodyProjection>(
  projection: Projection,
): Projection {
  const source = snapshotBodySource(projection);
  return mapLocalTurnItems(projection, (item) => dedupeTurnItemBodies(item, source));
}

/** Call on every decoded snapshot before reducers or caches see it. */
export function restoreSnapshotBodies<Projection extends BodyProjection>(
  projection: Projection,
): Projection {
  const source = snapshotBodySource(projection);
  return mapLocalTurnItems(projection, (item) => restoreTurnItemBodies(item, source));
}
