import { PackageResult, type PackageRequest } from "@paperkite/contracts/packages";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { runtime } from "../../lib/runtime";

export function requestPackage(
  request: PackageRequest,
  signal?: AbortSignal,
): Promise<PackageResult> {
  return runtime
    .runPromise(
      HttpClientRequest.post("/api/paperkite/packages").pipe(
        HttpClientRequest.bodyJson(request),
        Effect.flatMap(HttpClient.execute),
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(PackageResult)),
        Effect.orElseSucceed(() => ({ type: "error", reason: "storage" }) as const),
      ),
      { signal },
    )
    .catch(() => ({ type: "error", reason: "storage" }) as const);
}
