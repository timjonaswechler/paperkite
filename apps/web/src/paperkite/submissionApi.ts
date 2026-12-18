import { SubmissionResult, type SubmissionRequest } from "@paperkite/contracts/submissions";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { runtime } from "../lib/runtime";

export function requestSubmission(
  request: SubmissionRequest,
  signal?: AbortSignal,
): Promise<SubmissionResult> {
  return runtime
    .runPromise(
      HttpClientRequest.post("/api/paperkite/submissions").pipe(
        HttpClientRequest.bodyJson(request),
        Effect.flatMap(HttpClient.execute),
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(SubmissionResult)),
        Effect.orElseSucceed(() => ({ type: "error", reason: "storage" }) as const),
      ),
      { signal },
    )
    .catch(() => ({ type: "error", reason: "storage" }) as const);
}
