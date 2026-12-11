import { expect, it } from "vite-plus/test";
import {
  createBrowserRpcRecorder,
  diagnosticFrame,
  diagnosticSource,
} from "../test/browserRpcDiagnostics";

it("preserves synchronous resolution values and the original thrown error", () => {
  const reports: unknown[] = [];
  const recorder = createBrowserRpcRecorder((value) => reports.push(value));
  const value = { exported: true };
  expect(recorder.resolve(() => value, { module: "fixture" })).toBe(value);
  const error = new Error("SYNTHETIC_PRIVATE_ERROR_TEXT");
  let caught: unknown;
  try {
    recorder.resolve(
      () => {
        throw error;
      },
      { module: "fixture" },
    );
  } catch (failure) {
    caught = failure;
  }
  expect(caught).toBe(error);
  expect(JSON.stringify(reports)).not.toContain(error.message);
});

it("reports a pending mock at close and propagates the same asynchronous rejection", async () => {
  const reports: { reason: string; pending: readonly unknown[] }[] = [];
  const recorder = createBrowserRpcRecorder((value) => reports.push(value));
  const pending = Promise.withResolvers<unknown>();
  const result = recorder.resolve(() => pending.promise, {
    module: "fixture",
    file: "fixture.test.ts",
  });
  recorder.closed("page.close");
  expect(reports).toMatchObject([
    { reason: "page.close", pending: [{ module: "fixture", file: "fixture.test.ts" }] },
  ]);
  const error = Object.assign(new Error("SYNTHETIC_PRIVATE_ERROR_TEXT"), {
    code: "VITEST_BROWSER_CONNECTION_CLOSED",
  });
  const rejected = expect(result).rejects.toBe(error);
  pending.reject(error);
  await rejected;
  expect(reports.at(-1)).toMatchObject({ reason: "mock.error", pending: [] });
  expect(JSON.stringify(reports)).toContain("VITEST_BROWSER_CONNECTION_CLOSED");
  expect(JSON.stringify(reports)).not.toContain(error.message);
});

it("bounds diagnostic history and strips origins, tokens and absolute checkout prefixes", () => {
  const reports: { history: readonly unknown[] }[] = [];
  const recorder = createBrowserRpcRecorder((value) => reports.push(value), 3);
  for (let i = 0; i < 10; i++) recorder.record("file.setup", { file: "fixture.test.ts" });
  recorder.closed("page.crash", {}, true);
  expect(reports[0]?.history).toHaveLength(3);
  const id = "00000000-0000-4000-8000-000000000001";
  expect(
    diagnosticFrame(
      `http://synthetic.invalid/?apiToken=SYNTHETIC_SECRET&iframeId=${id}&other=SYNTHETIC_SECRET`,
    ),
  ).toBe(`/?iframeId=${id}`);
  expect(
    diagnosticSource(
      "/synthetic/checkout/apps/web/src/fixture.ts?token=SYNTHETIC_SECRET",
      "/synthetic/checkout/apps/web",
    ),
  ).toBe("apps/web/src/fixture.ts");
  expect(diagnosticFrame("data:text/html,SYNTHETIC_SECRET")).toBe("data:");
  expect(diagnosticFrame("http://[")).toBe("[invalid-frame]");
  expect(
    diagnosticSource("https://synthetic.invalid/SYNTHETIC_SECRET", "/synthetic/checkout/apps/web"),
  ).toBe("[external-module]");
  expect(
    diagnosticFrame(`ws://synthetic.invalid/__vitest_api__?apiToken=SYNTHETIC_SECRET&rpcId=${id}`),
  ).toBe(`/__vitest_api__?rpcId=${id}`);
  expect(diagnosticFrame("https://synthetic.invalid/preview/SYNTHETIC_SECRET")).toBe(
    "[non-test-frame]",
  );
});
