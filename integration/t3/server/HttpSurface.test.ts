import { expect, it } from "@effect/vitest";
import {
  EnvironmentAuthenticatedAuth,
  PaperkiteEnvironmentHttpApi,
  PaperkiteWsRpcGroup,
  RpcScopeAuthorization,
  WsRpcGroup,
  WS_METHODS,
} from "@t3tools/contracts";

it("exposes public product operations without authentication, OAuth, Connect, pairing or peer HTTP endpoints", () => {
  const groups = PaperkiteEnvironmentHttpApi.groups;
  const paths = Object.values(groups).flatMap((group) =>
    Object.values(group.endpoints).map((endpoint) => endpoint.path),
  );
  for (const path of [
    "/api/connect/link-proof",
    "/api/connect/relay-config",
    "/api/connect/link-state",
    "/api/connect/reachability",
    "/api/connect/unlink",
    "/api/connect/preferences",
    "/api/connect/live-activity-preference",
    "/api/t3-connect/health",
    "/api/t3-connect/mint-credential",
    "/api/peer-link/client-pairing",
    "/api/auth/pairing-token",
    "/api/auth/pairing-links/revoke",
    "/api/auth/connect-devices/approve",
    "/api/auth/connect-devices/revoke",
  ])
    expect(paths).not.toContain(path);
  expect(Object.keys(groups)).not.toContain("auth");
  expect(Object.keys(groups)).not.toContain("mcpOAuth");
  expect(paths.some((path) => path.startsWith("/api/auth/") || path.startsWith("/oauth/"))).toBe(
    false,
  );
  for (const group of Object.values(groups)) {
    for (const endpoint of Object.values(group.endpoints)) {
      expect(endpoint.middlewares.has(EnvironmentAuthenticatedAuth)).toBe(false);
    }
  }
  expect(paths).toContain("/.well-known/t3/environment");
  expect(Object.keys(groups)).toEqual(
    expect.arrayContaining(["projects", "orchestration", "voice"]),
  );
  expect(
    [...PaperkiteWsRpcGroup.requests.values()].some((rpc) =>
      [...rpc.middlewares].some((middleware) => middleware.key === RpcScopeAuthorization.key),
    ),
  ).toBe(false);
  expect(
    [...WsRpcGroup.requests.values()].some((rpc) =>
      [...rpc.middlewares].some((middleware) => middleware.key === RpcScopeAuthorization.key),
    ),
  ).toBe(true);
  expect(PaperkiteWsRpcGroup.requests.has("subscribeAuthAccess")).toBe(false);
  const peerMethods = [...WsRpcGroup.requests.values()].filter((rpc) =>
    rpc._tag.startsWith("peerLinks."),
  );
  expect(peerMethods.length).toBeGreaterThan(0);
  for (const rpc of peerMethods) expect(PaperkiteWsRpcGroup.requests.has(rpc._tag)).toBe(false);
  expect(PaperkiteWsRpcGroup.requests.has(WS_METHODS.guestShareCreate)).toBe(false);
});
