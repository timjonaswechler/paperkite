import { afterEach, describe, expect, it } from "vite-plus/test";
import { LOCAL_DEVICE_HOST_ID } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { HttpClient, HttpClientResponse, HttpRouter } from "effect/http";
import type * as DeviceHost from "./DeviceHost.ts";
import * as DeviceService from "./DeviceService.ts";
import * as DeviceHubProxy from "./DeviceHubProxy.ts";

const disposers: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose();
});

const fixture = ({
  upstream,
  stream,
  ready = true,
}: {
  upstream?: DeviceHost.DeviceHostReady["upstream"];
  stream?: ReadableStream<Uint8Array>;
  ready?: boolean;
} = {}) => {
  let finalized = 0;
  const requests: string[] = [];
  const screenshots: Array<Parameters<DeviceService.DeviceService["Service"]["screenshot"]>[0]> =
    [];
  const headers: Array<Readonly<Record<string, string>>> = [];
  const unexpectedOperation = Effect.die("Unexpected device operation");
  const client = HttpClient.make((request, _url, signal) =>
    Effect.sync(() => {
      requests.push(request.url);
      headers.push(request.headers);
      signal.addEventListener("abort", () => {
        finalized++;
      });
      return HttpClientResponse.fromWeb(
        request,
        new Response(stream ?? "frame", {
          headers: {
            "set-cookie": "upstream=1",
            "clear-site-data": '"*"',
            "content-type": "text/html",
            "content-security-policy": "script-src *",
          },
        }),
      );
    }),
  );
  const { handler, dispose } = HttpRouter.toWebHandler(
    DeviceHubProxy.layer.pipe(
      Layer.provideMerge(
        Layer.mock(DeviceService.DeviceService)({
          currentReadiness: (hostId) =>
            Effect.succeed(
              ready
                ? {
                    hostId: hostId ?? LOCAL_DEVICE_HOST_ID,
                    nodePath: "node",
                    hub: { origin: "http://hub.test", token: "hub-token" },
                    devices: {
                      list: unexpectedOperation,
                      boot: () => unexpectedOperation,
                      attach: () => unexpectedOperation,
                      shutdown: () => unexpectedOperation,
                      screenshot: () => unexpectedOperation,
                    },
                    run: () => unexpectedOperation,
                    helpers: { serveSimAxSettings: null, serveSimCli: null },
                    ...(upstream ? { upstream } : {}),
                  }
                : null,
            ),
          screenshot: (input) =>
            Effect.sync(() => {
              screenshots.push(input);
              return {
                device: {
                  hostId: input.hostId ?? LOCAL_DEVICE_HOST_ID,
                  id: input.deviceId,
                  platform: "ios",
                  name: "Phone",
                  version: "27.0",
                  booted: true,
                  physical: false,
                },
                png: new Uint8Array([137, 80, 78, 71]),
              };
            }),
        }),
      ),
      Layer.provideMerge(Layer.succeed(HttpClient.HttpClient, client)),
    ),
    { disableLogger: true },
  );
  disposers.push(dispose);
  return { handler, requests, screenshots, headers, finalized: () => finalized };
};

describe("device hub proxy", () => {
  it("releases the upstream response after forwarding its body and strips tickets", async () => {
    const { handler, requests, headers, finalized } = fixture();
    const response = await handler(
      new Request("http://t3.test/api/device-hub/api/devices?wsTicket=secret", {
        headers: { cookie: "legacy=secret", authorization: "Bearer legacy", dpop: "legacy-proof" },
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("frame");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("clear-site-data")).toBeNull();
    // Opened as a page, a hub response gets an opaque origin and no script.
    expect(response.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(requests).toEqual(["http://hub.test/api/devices"]);
    expect(headers[0]?.authorization).toBe("Bearer hub-token");
    expect(headers[0]).not.toHaveProperty("cookie");
    expect(headers[0]).not.toHaveProperty("dpop");
    expect(finalized()).toBe(1);
  });

  it("releases the upstream when a public HTTP stream is cancelled", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => controller.enqueue(new Uint8Array([1])),
    });
    const { handler, finalized } = fixture({ stream });
    const response = await handler(
      new Request("http://t3.test/api/device-hub/vendor/serve-sim/helper/device/stream.avcc"),
    );
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    expect(await reader.read()).toEqual({ done: false, value: new Uint8Array([1]) });
    await reader.cancel();
    expect(finalized()).toBe(1);
  });

  it("lets a public operator tune streams and read or change Android fold state", async () => {
    const { handler, requests } = fixture();
    const tuning = "http://t3.test/api/device-hub/vendor/serve-emu/api/stream-settings";
    const tuned = await handler(new Request(tuning, { method: "POST" }));
    expect(tuned.status).toBe(200);
    await tuned.text();
    const fold = "http://t3.test/api/device-hub/vendor/serve-emu/api/fold?device=emulator-5554";
    for (const method of ["GET", "POST"]) {
      const response = await handler(
        new Request(fold, {
          method,
          ...(method === "POST" ? { body: '{"posture":"closed"}' } : {}),
        }),
      );
      expect(response.status).toBe(200);
      await response.text();
    }
    expect(requests).toEqual([
      "http://hub.test/vendor/serve-emu/api/stream-settings",
      "http://hub.test/vendor/serve-emu/api/fold?device=emulator-5554",
      "http://hub.test/vendor/serve-emu/api/fold?device=emulator-5554",
    ]);
  });

  it("presents fold changes from an HTTPS client as same-origin hub requests", async () => {
    const { handler, headers } = fixture();
    const response = await handler(
      new Request(
        "https://relay.test/api/device-hub/vendor/serve-emu/api/fold?device=emulator-5554",
        {
          method: "POST",
          headers: { origin: "https://relay.test", "x-forwarded-proto": "https" },
          body: '{"posture":"opened"}',
        },
      ),
    );
    expect(response.status).toBe(200);
    await response.text();
    expect(headers).toHaveLength(1);
    expect(headers[0]?.origin).toBe("http://hub.test");
    expect(headers[0]?.authorization).toBe("Bearer hub-token");
    expect(headers[0]).not.toHaveProperty("x-forwarded-proto");
  });

  it("lets a public viewer negotiate a WebRTC stream", async () => {
    const { handler, requests, headers } = fixture();
    const offer = await handler(
      new Request("http://t3.test/api/device-hub/vendor/serve-sim/helper/udid-1/webrtc/offer", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: '{"type":"offer"}',
      }),
    );
    expect(offer.status).toBe(200);
    await offer.text();
    expect(requests).toEqual(["http://hub.test/vendor/serve-sim/helper/udid-1/webrtc/offer"]);
    expect(headers[0]?.["content-type"]).toBe("application/json");
  });

  it("lets a public viewer read Android stream capabilities and signal WebRTC", async () => {
    const { handler, requests } = fixture();
    const hub = "http://t3.test/api/device-hub/vendor/serve-emu";
    const api = await handler(new Request(`${hub}/api?device=session-1`));
    expect(api.status).toBe(200);
    await api.text();
    for (const action of ["offer", "close"]) {
      const signal = await handler(
        new Request(`${hub}/webrtc/${action}?device=session-1`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: '{"sessionId":"viewer"}',
        }),
      );
      expect(signal.status).toBe(200);
      await signal.text();
    }
    expect(requests).toEqual([
      "http://hub.test/vendor/serve-emu/api?device=session-1",
      "http://hub.test/vendor/serve-emu/webrtc/offer?device=session-1",
      "http://hub.test/vendor/serve-emu/webrtc/close?device=session-1",
    ]);
    expect((await handler(new Request(`${hub}/api`, { method: "POST" }))).status).toBe(405);
    expect((await handler(new Request(`${hub}/webrtc/offer`))).status).toBe(405);
  });

  it("sends requests a host routes itself to its upstream with its credentials", async () => {
    const { handler, requests, headers } = fixture({
      upstream: (hubPath, search) =>
        Effect.succeed(
          hubPath === "/vendor/serve-sim/api"
            ? {
                url: `https://session.test${hubPath.slice("/vendor/serve-sim".length)}?${search}`,
                headers: { authorization: "Bearer session-token" },
                protocols: [],
              }
            : null,
        ),
    });
    const routed = await handler(
      new Request("http://t3.test/api/device-hub/vendor/serve-sim/api?device=udid-1&hostId=eas", {
        headers: { authorization: "Bearer environment-token" },
      }),
    );
    expect(routed.status).toBe(200);
    expect(routed.headers.get("set-cookie")).toBeNull();
    await routed.text();
    expect(requests).toEqual(["https://session.test/api?device=udid-1"]);
    expect(headers[0]?.authorization).toBe("Bearer session-token");
    const unrouted = await handler(
      new Request("http://t3.test/api/device-hub/vendor/serve-sim/helper/udid-2/stream.mjpeg"),
    );
    expect(unrouted.status).toBe(404);
    expect(requests).toHaveLength(1);
  });

  it("never forwards the vendor shell endpoint", async () => {
    const { handler, requests } = fixture();
    expect(
      (
        await handler(
          new Request("http://t3.test/api/device-hub/vendor/serve-sim/exec", { method: "POST" }),
        )
      ).status,
    ).toBe(404);
    expect(requests).toEqual([]);
  });

  it.each(["serve-sim", "serve-emu"])(
    "captures %s screenshots through hosts with their own stream routing",
    async (vendor) => {
      const { handler, requests, screenshots } = fixture({ upstream: () => Effect.succeed(null) });
      const response = await handler(
        new Request(
          `http://t3.test/api/device-hub/vendor/${vendor}/api/screenshot?device=udid-1&hostId=pool`,
          {
            method: "POST",
          },
        ),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/png");
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(
        new Uint8Array([137, 80, 78, 71]),
      );
      expect(requests).toEqual([]);
      expect(screenshots).toEqual([{ hostId: "pool", deviceId: "udid-1" }]);
    },
  );
});

it("returns unavailable without forwarding when the device hub is not running", async () => {
  const { handler, requests } = fixture({ ready: false });
  const response = await handler(new Request("http://t3.test/api/device-hub/api/devices"));
  expect(response.status).toBe(503);
  expect(requests).toEqual([]);
});

it("rejects unsupported Duo routes", async () => {
  const { handler, requests } = fixture();
  const response = await handler(
    new Request("http://t3.test/api/device-hub/vendor/serve-sim/helper/duo/panel/1/webrtc/offer"),
  );
  expect(response.status).toBe(404);
  expect(requests).toEqual([]);
});
