import { type SubmissionRequest, type SubmissionResult } from "@paperkite/contracts/submissions";
import { makeSubmissionStore } from "@paperkite/core/SubmissionStore";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

export class Submissions extends Context.Service<
  Submissions,
  {
    readonly execute: (request: SubmissionRequest) => Effect.Effect<SubmissionResult>;
  }
>()("t3/paperkite/integration/Submissions") {}

export const layer = Layer.effect(
  Submissions,
  Effect.gen(function* () {
    const store = yield* makeSubmissionStore;
    const process = Effect.fn("Submissions.execute")(function* (request: SubmissionRequest) {
      if (request.action === "list") return yield* store.list(request.applicationId);
      return yield* store.save(request);
    });
    const services = yield* Effect.context<Effect.Services<ReturnType<typeof process>>>();
    return Submissions.of({
      execute: (request) =>
        process(request).pipe(
          Effect.provide(services),
          Effect.catch((error) =>
            Effect.succeed<SubmissionResult>({
              type: "error",
              reason: typeof error === "string" ? error : "storage",
            }),
          ),
        ),
    });
  }),
);
