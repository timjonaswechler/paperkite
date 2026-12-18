import { type SetupChoice, SetupStatus } from "@paperkite/contracts/setup";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { useEffect, useState } from "react";
import { runtime } from "../lib/runtime";

const endpoint = "/api/paperkite/setup";

export function requestSetup(choice?: SetupChoice, signal?: AbortSignal) {
  const request = choice
    ? HttpClientRequest.post(endpoint).pipe(
        HttpClientRequest.bodyJson(choice),
        Effect.flatMap(HttpClient.execute),
      )
    : HttpClient.get(endpoint);
  return runtime
    .runPromise(
      request.pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(SetupStatus)),
        Effect.timeout("8 seconds"),
        Effect.orElseSucceed(() => null),
      ),
      { signal },
    )
    .catch(() => null);
}

export function useSetup(enabled = true) {
  const [status, setStatus] = useState<SetupStatus | null>();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- read the installation status on entry and cancel when navigating away
  useEffect(() => {
    if (!enabled || status !== undefined) return;
    const controller = new AbortController();
    void requestSetup(undefined, controller.signal).then((result) => {
      if (!controller.signal.aborted) setStatus(result);
    });
    return () => controller.abort();
  }, [enabled, status]);
  return { status, retry: () => setStatus(undefined) };
}
