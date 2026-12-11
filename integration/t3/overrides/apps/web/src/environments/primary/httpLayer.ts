import { layerRemoteHttpClient } from "@t3tools/client-runtime/single-server/http";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { FetchHttpClient } from "effect/http";

export function layerForCurrentOrigin() {
  return Layer.unwrap(
    Effect.sync(() =>
      Layer.merge(
        layerRemoteHttpClient(globalThis.fetch),
        Layer.succeed(FetchHttpClient.RequestInit, { credentials: "omit" }),
      ),
    ),
  );
}

export const layer = layerForCurrentOrigin();
