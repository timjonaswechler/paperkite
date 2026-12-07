import { afterEach, expect, it, vi } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Tracer from "effect/Tracer";
import "./runtime";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps ordinary client spans local and delegates to the configured tracer", async () => {
  vi.resetModules();
  const fetchFn = vi.fn<typeof fetch>(async () => new Response(null, { status: 202 }));
  vi.stubGlobal("fetch", fetchFn);
  const { runtime: freshRuntime } = await import("./runtime");
  const { setDelegate } = await import("../observability/clientTracer");
  const userSpans: Array<string> = [];

  try {
    expect(
      await freshRuntime.runPromise(
        Effect.succeed("operation completed").pipe(Effect.withSpan("before.delegate")),
      ),
    ).toBe("operation completed");
    setDelegate(
      Tracer.make({
        span(options) {
          userSpans.push(options.name);
          return new Tracer.NativeSpan(options);
        },
      }),
    );
    await freshRuntime.runPromise(Effect.void.pipe(Effect.withSpan("user.work")));
    expect(userSpans).toEqual(["user.work"]);
  } finally {
    setDelegate(null);
    await freshRuntime.dispose();
  }
  expect(fetchFn).not.toHaveBeenCalled();
});
