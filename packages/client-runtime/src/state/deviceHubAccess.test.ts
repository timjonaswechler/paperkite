import { expect, it } from "@effect/vitest";
import { EnvironmentId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { HttpClient } from "effect/http";
import { PrimaryConnectionTarget } from "../connection/model.ts";
import { resolveDeviceHubAccess } from "./deviceHubAccess.ts";

it.effect("opens same-origin device media without cookies or a websocket ticket", () =>
  Effect.gen(function* () {
    const target = new PrimaryConnectionTarget({
      environmentId: EnvironmentId.make("paperkite-instance"),
      label: "Paperkite",
      httpBaseUrl: "https://paperkite.example.test",
      wsBaseUrl: "wss://paperkite.example.test",
    });
    const requests: string[] = [];
    const client = HttpClient.make((request) => {
      requests.push(request.url);
      return Effect.die(new Error("No authentication request is permitted."));
    });
    const access = yield* resolveDeviceHubAccess({
      prepared: {
        target,
        environmentId: target.environmentId,
        label: target.label,
        httpBaseUrl: target.httpBaseUrl,
        socketUrl: "wss://paperkite.example.test/ws",
        httpAuthorization: null,
      },
      hubBasePath: "/api/devices",
    }).pipe(Effect.provideService(HttpClient.HttpClient, client));
    expect(access).toEqual({
      httpBase: "https://paperkite.example.test/api/devices",
      wsBase: "wss://paperkite.example.test/api/devices",
      query: {},
      credentials: false,
    });
    expect(requests).toEqual([]);
  }),
);
