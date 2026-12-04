import { normalizePreviewUrl } from "@t3tools/shared/preview";
import {
  isLocalLoopbackHost,
  isPrivateNetworkHost,
  normalizeHostname,
} from "@t3tools/shared/hostClassification";
import { readPreparedConnection } from "~/state/session";

function resolveServerUrl(rawUrl: string): string {
  const requested = new URL(normalizePreviewUrl(rawUrl));
  const hostname = normalizeHostname(requested.hostname);
  if (!isLocalLoopbackHost(hostname) && hostname !== "0.0.0.0" && hostname !== "::")
    return requested.href;
  const prepared = readPreparedConnection();
  if (prepared === null) throw new Error("The server is not connected.");
  const serverUrl = new URL(prepared.httpUrl);
  if (!isPrivateNetworkHost(serverUrl.hostname)) {
    throw new Error(
      "This server port requires a private-network address; a public server cannot expose its loopback ports directly.",
    );
  }
  const serverHost = normalizeHostname(serverUrl.hostname);
  requested.hostname = isLocalLoopbackHost(serverHost) ? "localhost" : serverUrl.hostname;
  return requested.href;
}

/** The current server's loopback ports are never replaced with this browser's loopback on failure. */
export const resolveDiscoveredServerUrl = (url: string): string => resolveServerUrl(url);
export const resolveExternalServerUrl = (url: string): string => resolveServerUrl(url);
