import {
  PaperkiteEnvironmentHttpApi as EnvironmentHttpApi,
  PullRequestUnavailableError,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import { annotateEnvironmentRequest } from "../paperkite/integration/HttpErrors.ts";

export const layer = HttpApiBuilder.group(EnvironmentHttpApi, "pullRequests", (handlers) =>
  handlers.handle(
    "diff",
    Effect.fn("environment.pullRequests.diff")(function* (args) {
      yield* annotateEnvironmentRequest(args.endpoint.name);
      return yield* new PullRequestUnavailableError({ reason: "feature-disabled" });
    }),
  ),
);
