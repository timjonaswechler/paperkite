import type { ThreadId } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import type {
  ThreadHistoryHandler,
  ThreadHistoryLoadEarlierResult,
} from "../../state/threadHistoryController.ts";
export type { ThreadHistoryHandler, ThreadHistoryLoadEarlierResult };
export interface ThreadHistoryRegistration {
  readonly threadId: ThreadId;
  readonly handler: ThreadHistoryHandler;
}
export class ThreadHistoryController extends Context.Service<
  ThreadHistoryController,
  {
    readonly register: (
      threadId: ThreadId,
      handler: ThreadHistoryHandler,
    ) => Effect.Effect<ThreadHistoryRegistration>;
    readonly unregister: (registration: ThreadHistoryRegistration) => Effect.Effect<void>;
    readonly loadEarlier: (
      threadId: ThreadId,
      throughEntryId?: string,
      workAnchorId?: string,
    ) => Effect.Effect<ThreadHistoryLoadEarlierResult>;
    readonly reconcilePendingWork: (threadId: ThreadId) => Effect.Effect<void>;
  }
>()("@t3tools/client-runtime/single-server/state/threadHistoryController") {}
export const layer = Layer.effect(
  ThreadHistoryController,
  Effect.gen(function* () {
    const handlers = yield* Ref.make(new Map<ThreadId, ThreadHistoryHandler>());
    return ThreadHistoryController.of({
      register: Effect.fn("ThreadHistoryController.register")((threadId, handler) =>
        Ref.update(handlers, (current) => new Map(current).set(threadId, handler)).pipe(
          Effect.as({ threadId, handler }),
        ),
      ),
      unregister: Effect.fn("ThreadHistoryController.unregister")(({ threadId, handler }) =>
        Ref.update(handlers, (current) => {
          if (current.get(threadId) !== handler) return current;
          const next = new Map(current);
          next.delete(threadId);
          return next;
        }),
      ),
      loadEarlier: Effect.fn("ThreadHistoryController.loadEarlier")(
        (threadId, throughEntryId, workAnchorId) =>
          Ref.get(handlers).pipe(
            Effect.flatMap(
              (current) =>
                current.get(threadId)?.loadEarlier(throughEntryId, workAnchorId) ??
                Effect.succeed({ _tag: "noop" } as const),
            ),
          ),
      ),
      reconcilePendingWork: Effect.fn("ThreadHistoryController.reconcilePendingWork")((threadId) =>
        Ref.get(handlers).pipe(
          Effect.flatMap((current) => current.get(threadId)?.reconcilePendingWork() ?? Effect.void),
        ),
      ),
    });
  }),
);
