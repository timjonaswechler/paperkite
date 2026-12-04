import { RuntimeStatus } from "@paperkite/contracts/runtime";
import * as RuntimePolicy from "@paperkite/core/RuntimePolicy";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import * as Runtime from "./Runtime.ts";

const api = HttpApi.make("paperkite").add(
  HttpApiGroup.make("runtime").add(
    HttpApiEndpoint.get("status", "/api/paperkite/runtime", {
      success: RuntimeStatus,
    }),
  ),
);

const handlers = HttpApiBuilder.group(
  api,
  "runtime",
  Effect.fnUntraced(function* (group) {
    const policy = yield* RuntimePolicy.RuntimePolicy;
    return group.handle(
      "status",
      Effect.fn("Paperkite.runtimeStatus")(() => Effect.succeed(policy.status)),
    );
  }),
);

export const layer = Layer.unwrap(
  Effect.map(Runtime.Profile, (profile) =>
    profile === undefined
      ? Layer.empty
      : Layer.mergeAll(
          HttpApiBuilder.layer(api).pipe(
            Layer.provide(handlers.pipe(Layer.provide(RuntimePolicy.layer(profile)))),
          ),
          // Unknown API URLs must not fall through to the web app's HTML fallback.
          HttpRouter.add("GET", "/api/*", HttpServerResponse.empty({ status: 404 })),
          HttpRouter.add("GET", "/oauth/*", HttpServerResponse.empty({ status: 404 })),
          HttpRouter.add("GET", "/.well-known/*", HttpServerResponse.empty({ status: 404 })),
        ),
  ),
);
