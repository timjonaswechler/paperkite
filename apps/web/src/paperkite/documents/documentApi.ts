import { DocumentResult, type DocumentRequest } from "@paperkite/contracts/documents";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { runtime } from "../../lib/runtime";

export function requestDocument(
  request: DocumentRequest,
  signal?: AbortSignal,
): Promise<DocumentResult> {
  return runtime
    .runPromise(
      HttpClientRequest.post("/api/paperkite/documents").pipe(
        HttpClientRequest.bodyJson(request),
        Effect.flatMap(HttpClient.execute),
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(DocumentResult)),
        Effect.orElseSucceed(() => ({ type: "error", reason: "storage" }) as const),
      ),
      { signal },
    )
    .catch(() => ({ type: "error", reason: "storage" }) as const);
}
