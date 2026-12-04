import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Context from "effect/Context";
import * as Option from "effect/Option";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import { getEnvironmentSpeechStreamUrl, installEnvironmentSpeechModel } from "./voice-input.ts";
import type { PreparedConnection } from "./connection.ts";

it.effect(
  "uses the singular server voice endpoints without media tickets or ambient credentials",
  () =>
    Effect.gen(function* () {
      const prepared: PreparedConnection = {
        httpUrl: "https://voice.example.test",
        socketUrl: "wss://voice.example.test/ws",
        label: "Voice fixture",
      };
      const paths: string[] = [];
      const client = HttpClient.make((request) =>
        Effect.gen(function* () {
          paths.push(new URL(request.url).pathname);
          expect(request.headers.authorization).toBeUndefined();
          const context = yield* Effect.context<never>();
          const init = Option.getOrUndefined(
            Context.getOption(context, FetchHttpClient.RequestInit),
          );
          expect(init?.redirect).toBe("error");
          expect(init?.credentials).toBe("omit");
          return HttpClientResponse.fromWeb(
            request,
            Response.json({ models: [], cancelled: true }),
          );
        }),
      );
      const url = yield* getEnvironmentSpeechStreamUrl(prepared);
      expect(url).toBe("wss://voice.example.test/ws/voice");
      expect(paths).toEqual([]);
      const result = yield* installEnvironmentSpeechModel(prepared, "fixture-model").pipe(
        Effect.provideService(HttpClient.HttpClient, client),
      );
      expect(result).toEqual({ models: [], cancelled: true });
      expect(paths).toEqual(["/api/voice/models/download"]);
    }),
);
