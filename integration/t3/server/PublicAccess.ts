import { AuthEnvironmentMaintainScope, type ServerAuthDescriptor } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as ServerConfig from "../../config.ts";
import { requestUrl } from "../../requestUrl.ts";

// Pinned SDKs still require the cookie-name field. This name is metadata only: no cookie or session is issued.
export const descriptor: ServerAuthDescriptor = {
  policy: "unsafe-no-auth",
  bootstrapMethods: [],
  sessionMethods: [],
  sessionCookieName: "paperkite-no-session",
  serverUpdateScope: AuthEnvironmentMaintainScope,
};

export function acceptsBrowserRequest(input: {
  readonly origin: string | undefined;
  readonly requestOrigin: string | undefined;
  readonly fetchSite: string | undefined;
  readonly allowedOrigins: ReadonlyArray<string>;
}): boolean {
  if (input.origin === undefined) {
    return (
      input.fetchSite === undefined ||
      input.fetchSite === "none" ||
      input.fetchSite === "same-origin"
    );
  }
  if (input.origin === "null") return false;
  try {
    const origin = new URL(input.origin);
    return (
      (origin.protocol === "http:" || origin.protocol === "https:") &&
      origin.origin === input.origin &&
      (origin.origin === input.requestOrigin || input.allowedOrigins.includes(origin.origin))
    );
  } catch {
    return false;
  }
}

export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const allowedOrigins = [
      ...(config.devUrl ? [config.devUrl.origin] : []),
      ...config.devAllowedOrigins,
    ];
    return HttpRouter.middleware(
      (effect) =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;
          const url = requestUrl(request);
          const pathname =
            Option.getOrUndefined(url)?.pathname ?? request.url.split("?", 1)[0] ?? "";
          // Signed asset capabilities remain usable in isolated previews; their own route verifies file identity and expiry.
          const signedRead =
            (request.method === "GET" || request.method === "HEAD") &&
            pathname.startsWith("/api/assets/");
          const protectedSurface =
            pathname.startsWith("/api/") ||
            pathname === "/ws" ||
            pathname === "/mcp" ||
            pathname.startsWith("/oauth");
          if (
            protectedSurface &&
            !signedRead &&
            !acceptsBrowserRequest({
              origin: request.headers.origin,
              requestOrigin: Option.getOrUndefined(url)?.origin,
              fetchSite: request.headers["sec-fetch-site"],
              allowedOrigins,
            })
          ) {
            return HttpServerResponse.jsonUnsafe({ code: "origin_forbidden" }, { status: 403 });
          }
          if (request.method === "OPTIONS" && protectedSurface && pathname !== "/mcp") {
            return HttpServerResponse.empty({
              status: 204,
              headers: {
                ...(request.headers.origin
                  ? { "access-control-allow-origin": request.headers.origin }
                  : {}),
                "access-control-allow-methods": "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS",
                "access-control-allow-headers":
                  "content-type, b3, traceparent, x-t3-orchestration-protocol",
                vary: "Origin",
              },
            });
          }
          const response = yield* effect;
          if (!request.headers.origin || !protectedSurface || pathname === "/mcp" || signedRead)
            return response;
          return HttpServerResponse.setHeaders(response, {
            "access-control-allow-origin": request.headers.origin,
            vary: [
              ...new Set([
                ...(response.headers.vary?.split(",").map((part) => part.trim()) ?? []),
                "Origin",
              ]),
            ].join(", "),
          });
        }),
      { global: true },
    );
  }),
);
