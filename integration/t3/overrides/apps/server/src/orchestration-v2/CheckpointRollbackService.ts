import {
  CheckpointId,
  CheckpointScopeId,
  type CommandId,
  latestProviderTurnForAttempt,
  type OrchestrationV2DomainEvent,
  ProviderThreadId,
  ThreadId,
} from "@t3tools/contracts/single-server";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { EventSinkV2 } from "./EventSink.ts";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import { ProjectionStoreV2 } from "./ProjectionStore.ts";
import type * as ProviderAdapter from "@t3tools/provider-core/server/single-server/ProviderAdapter";
import { ProviderSessionManagerV2 } from "./ProviderSessionManager.ts";
import { RuntimePolicyAboveCeilingError, RuntimePolicyV2 } from "./RuntimePolicy.ts";
import * as ThreadCommandExecutor from "./ThreadCommandExecutor.ts";

export const ROLLBACK_FAILED_MESSAGE =
  "The provider could not roll back this conversation. Try again; if it keeps failing, check the provider and server logs.";

export class CheckpointRollbackExecutionError extends Schema.TaggedError<CheckpointRollbackExecutionError>()(
  "CheckpointRollbackExecutionError",
  {
    reason: Schema.Literals([
      "rollback-target-invalid",
      "active-provider-changed",
      "provider-turn-unavailable",
      "unexpected-failure",
      "file-restore-unavailable",
    ]),
    threadId: ThreadId,
    providerThreadId: ProviderThreadId,
    checkpointId: CheckpointId,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    switch (this.reason) {
      case "rollback-target-invalid":
        return `Rollback target ${this.checkpointId} for provider thread ${this.providerThreadId} on thread ${this.threadId} is incomplete or invalid.`;
      case "active-provider-changed":
        return `Active provider changed before rollback target ${this.checkpointId} could execute on thread ${this.threadId}.`;
      case "provider-turn-unavailable":
        return `Provider turn for rollback target ${this.checkpointId} is unavailable on provider thread ${this.providerThreadId}.`;
      case "file-restore-unavailable":
        return "File rollback is unavailable in Paperkite.";
      case "unexpected-failure":
        return ROLLBACK_FAILED_MESSAGE;
    }
  }
}

const isCheckpointRollbackExecutionError = Schema.is(CheckpointRollbackExecutionError);
const isRuntimePolicyAboveCeilingError = Schema.is(RuntimePolicyAboveCeilingError);

export function rollbackFailureClientMessage(error: CheckpointRollbackExecutionError): string {
  if (error.reason === "file-restore-unavailable") return error.message;
  return isRuntimePolicyAboveCeilingError(error.cause)
    ? error.cause.message
    : ROLLBACK_FAILED_MESSAGE;
}

export interface CheckpointRollbackServiceV2Shape {
  readonly execute: (input: {
    readonly threadId: ThreadId;
    readonly providerThreadId: ProviderThreadId;
    readonly checkpointId: CheckpointId;
    readonly scopeId: CheckpointScopeId;
    readonly restoreFiles?: boolean;
    /** The rewind command: names the request when repositories are reported as left unrestored. */
    readonly requestId?: CommandId;
  }) => Effect.Effect<void, CheckpointRollbackExecutionError>;
}

export class CheckpointRollbackServiceV2 extends Context.Service<
  CheckpointRollbackServiceV2,
  CheckpointRollbackServiceV2Shape
>()("t3/orchestration-v2/CheckpointRollbackService/CheckpointRollbackServiceV2") {}

export const layer: Layer.Layer<
  CheckpointRollbackServiceV2,
  never,
  | EventSinkV2
  | IdAllocator.IdAllocatorV2
  | ProjectionStoreV2
  | ProviderSessionManagerV2
  | RuntimePolicyV2
  | ThreadCommandExecutor.ThreadCommandExecutor
> = Layer.effect(
  CheckpointRollbackServiceV2,
  Effect.gen(function* () {
    const eventSink = yield* EventSinkV2;
    const ids = yield* IdAllocator.IdAllocatorV2;
    const projections = yield* ProjectionStoreV2;
    const sessions = yield* ProviderSessionManagerV2;
    const runtimePolicy = yield* RuntimePolicyV2;
    const threadCommands = yield* ThreadCommandExecutor.ThreadCommandExecutor;

    const execute: CheckpointRollbackServiceV2Shape["execute"] = Effect.fn(
      "orchestrationV2.checkpointRollback.execute",
    )(
      function* (input) {
        if (input.restoreFiles !== false) {
          return yield* new CheckpointRollbackExecutionError({
            reason: "file-restore-unavailable",
            threadId: input.threadId,
            providerThreadId: input.providerThreadId,
            checkpointId: input.checkpointId,
          });
        }
        const context = yield* projections.getCheckpointRollbackContext(input.threadId, input);
        if (context.thread.deletedAt !== null) return;
        const {
          providerThread,
          checkpoint,
          scope,
          targetAttempt,
          runsToRollback,
          staleCheckpoints,
        } = context;
        const invalidTarget = () =>
          new CheckpointRollbackExecutionError({
            reason: "rollback-target-invalid",
            threadId: input.threadId,
            providerThreadId: input.providerThreadId,
            checkpointId: input.checkpointId,
          });
        if (
          providerThread === undefined ||
          providerThread.providerSessionId === null ||
          checkpoint === undefined ||
          scope === undefined ||
          // A repository's checkpoints follow the thread's; they are not a place to rewind to.
          typeof scope.repositoryPath === "string" ||
          checkpoint.scopeId !== scope.id ||
          (checkpoint.status !== "ready" &&
            checkpoint.status !== "error" &&
            checkpoint.status !== "missing")
        ) {
          return yield* invalidTarget();
        }
        if (
          providerThread.id !== context.thread.activeProviderThreadId ||
          providerThread.providerInstanceId !== context.thread.modelSelection.instanceId
        ) {
          return yield* new CheckpointRollbackExecutionError({
            reason: "active-provider-changed",
            threadId: input.threadId,
            providerThreadId: input.providerThreadId,
            checkpointId: input.checkpointId,
          });
        }

        const targetOrdinal = checkpoint.appRunOrdinal ?? 0;
        const rollbackTarget: ProviderAdapter.ProviderAdapterV2RollbackTarget =
          targetOrdinal === 0
            ? {
                type: "thread_start",
                checkpointId: checkpoint.id,
                appRunOrdinal: 0,
              }
            : yield* Effect.gen(function* () {
                const targetTurn =
                  latestProviderTurnForAttempt(context.providerTurns, targetAttempt?.id) ??
                  context.providerTurns.find((turn) => turn.id === targetAttempt?.providerTurnId);
                if (
                  targetAttempt === undefined ||
                  targetTurn === undefined ||
                  targetTurn.providerThreadId !== providerThread.id
                ) {
                  return yield* new CheckpointRollbackExecutionError({
                    reason: "provider-turn-unavailable",
                    threadId: input.threadId,
                    providerThreadId: input.providerThreadId,
                    checkpointId: input.checkpointId,
                  });
                }
                const { attempt } = yield* projections.getProviderControlContext(input.threadId, {
                  providerThreadId: providerThread.id,
                  providerTurnId: targetTurn.id,
                  attemptId: targetAttempt.id,
                });
                const message =
                  attempt === undefined
                    ? undefined
                    : yield* projections.getRunMessage(input.threadId, attempt.runId);
                return {
                  type: "provider_turn" as const,
                  checkpointId: checkpoint.id,
                  appRunOrdinal: targetOrdinal,
                  providerTurn: targetTurn,
                  ...(message === undefined ? {} : { message }),
                };
              });

        const modelSelection = context.thread.modelSelection;
        const resolvedRuntimePolicy = yield* runtimePolicy.resolve({
          thread: context.thread,
          modelSelection,
        });
        const existingSession = context.providerSession;
        const session = yield* sessions.open({
          threadId: input.threadId,
          providerSessionId: providerThread.providerSessionId,
          modelSelection,
          runtimePolicy: resolvedRuntimePolicy,
          ...(existingSession === undefined ? {} : { resumeFromSession: existingSession }),
          ...(providerThread.nativeThreadRef?.nativeId == null
            ? {}
            : { initialNativeThreadId: providerThread.nativeThreadRef.nativeId }),
          ...(providerThread.nativeMetadata?.itemIdentityVersion === undefined
            ? {}
            : {
                initialProviderItemIdentityVersion:
                  providerThread.nativeMetadata.itemIdentityVersion,
              }),
        });

        // Rolled-back turns remain in audit history but no longer exist in the provider conversation.
        const rolledBackAttemptIds = new Set(context.rolledBackAttemptIds);
        const providerThreadTurns = context.providerTurns.filter(
          (turn) =>
            turn.providerThreadId === providerThread.id &&
            (turn.runAttemptId === null || !rolledBackAttemptIds.has(turn.runAttemptId)),
        );

        const snapshot =
          runsToRollback.length === 0
            ? { providerThread }
            : yield* session.rollbackThread({
                providerThread,
                target: rollbackTarget,
                providerThreadTurns,
              });
        // Lock against full-row thread writes that could restore the old native session after rollback.
        yield* threadCommands.withLock(
          input.threadId,
          Effect.gen(function* () {
            const now = yield* DateTime.now;
            const makeEvent = <Event extends OrchestrationV2DomainEvent>(
              event: Omit<Event, "id">,
            ) =>
              Effect.map(
                ids.allocate.event({ threadId: event.threadId }),
                (id) =>
                  ({
                    ...event,
                    id,
                  }) as Event,
              );
            const events: Array<OrchestrationV2DomainEvent> = [];
            events.push(
              yield* makeEvent({
                type: "provider-thread.updated",
                threadId: input.threadId,
                driver: providerThread.driver,
                providerInstanceId: providerThread.providerInstanceId,
                occurredAt: now,
                payload: {
                  ...snapshot.providerThread,
                  lastRunOrdinal: targetOrdinal === 0 ? null : targetOrdinal,
                  updatedAt: now,
                },
              }),
            );
            for (const staleCheckpoint of staleCheckpoints) {
              events.push(
                yield* makeEvent({
                  type: "checkpoint.captured",
                  threadId: input.threadId,
                  ...(staleCheckpoint.runId === null ? {} : { runId: staleCheckpoint.runId }),
                  nodeId: staleCheckpoint.nodeId,
                  providerInstanceId: providerThread.providerInstanceId,
                  occurredAt: now,
                  payload: { ...staleCheckpoint, status: "stale" },
                }),
              );
            }
            for (const run of runsToRollback) {
              const rootNode = context.rootNodes.find(
                (candidate) => candidate.id === run.rootNodeId,
              );
              events.push(
                yield* makeEvent({
                  type: "run.updated",
                  threadId: input.threadId,
                  runId: run.id,
                  ...(rootNode === undefined ? {} : { nodeId: rootNode.id }),
                  providerInstanceId: run.providerInstanceId,
                  occurredAt: now,
                  payload: { ...run, status: "rolled_back", completedAt: now },
                }),
              );
              if (rootNode !== undefined) {
                events.push(
                  yield* makeEvent({
                    type: "node.updated",
                    threadId: input.threadId,
                    runId: run.id,
                    nodeId: rootNode.id,
                    providerInstanceId: run.providerInstanceId,
                    occurredAt: now,
                    payload: { ...rootNode, status: "rolled_back", completedAt: now },
                  }),
                );
              }
            }
            yield* eventSink.write({ events });
          }),
        );
      },
      (effect, input) =>
        effect.pipe(
          Effect.mapError((cause) =>
            isCheckpointRollbackExecutionError(cause)
              ? cause
              : new CheckpointRollbackExecutionError({
                  reason: "unexpected-failure",
                  threadId: input.threadId,
                  providerThreadId: input.providerThreadId,
                  checkpointId: input.checkpointId,
                  cause,
                }),
          ),
        ),
    );

    return CheckpointRollbackServiceV2.of({ execute });
  }),
);
