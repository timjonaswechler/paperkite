import * as HttpObservability from "@t3tools/shared/httpObservability";
import * as Layer from "effect/Layer";
import { FetchHttpClient, HttpClient } from "effect/http";

/** Shared transport and observability only; protocol/authentication bindings belong to callers. */
export const layerRemoteHttpClient = (
  fetchFn: typeof globalThis.fetch,
): Layer.Layer<HttpClient.HttpClient> =>
  Layer.merge(
    FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetchFn))),
    HttpObservability.layer,
  );
