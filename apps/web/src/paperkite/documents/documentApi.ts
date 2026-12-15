import {
  LetterResult,
  type LetterRequest,
  DocumentResult,
  type DocumentRequest,
} from "@paperkite/contracts/documents";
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

export function requestLetter(request: LetterRequest, signal?: AbortSignal) {
  return runtime
    .runPromise(
      HttpClientRequest.post("/api/paperkite/applications/letter").pipe(
        HttpClientRequest.bodyJson(request),
        Effect.flatMap(HttpClient.execute),
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(LetterResult)),
        Effect.timeout("15 seconds"),
        Effect.orElseSucceed(() => null),
      ),
      { signal },
    )
    .catch(() => null);
}
