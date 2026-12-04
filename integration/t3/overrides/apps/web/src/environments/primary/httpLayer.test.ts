import { expect, it, vi } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { HttpClient } from "effect/http";

import * as PrimaryEnvironmentHttpLayer from "./httpLayer";

it.effect("sends primary HTTP requests without browser cookies or authorization", () =>
  Effect.gen(function* () {
    using fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 200 }));
    yield* HttpClient.get("http://paperkite.example.test/api/runtime").pipe(
      Effect.provide(PrimaryEnvironmentHttpLayer.layerForCurrentOrigin()),
    );
    const call = fetchMock.mock.calls[0];
    if (call === undefined) throw new Error("Expected a primary HTTP request.");
    const request = new Request(call[0], call[1]);
    expect(request.credentials).toBe("omit");
    expect(request.headers.get("authorization")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  }),
);
