import { AttachmentResult, type AttachmentRequest } from "@paperkite/contracts/attachments";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { runtime } from "../../lib/runtime";

export function requestAttachment(
  request: AttachmentRequest,
  signal?: AbortSignal,
): Promise<AttachmentResult> {
  return runtime
    .runPromise(
      HttpClientRequest.post("/api/paperkite/attachments").pipe(
        HttpClientRequest.bodyJson(request),
        Effect.flatMap(HttpClient.execute),
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(AttachmentResult)),
        Effect.orElseSucceed(() => ({ type: "error", reason: "storage" }) as const),
      ),
      { signal },
    )
    .catch(() => ({ type: "error", reason: "storage" }) as const);
}
