import * as Schema from "effect/Schema";
import type { ServerInfo } from "@t3tools/contracts/single-server";

export interface ServerTarget {
  readonly httpUrl: string;
  readonly socketUrl: string;
  readonly label: string;
  readonly descriptor?: ServerInfo;
}
export type PreparedConnection = ServerTarget;
export type NetworkStatus = "online" | "offline" | "unknown";
export class ConnectionError extends Schema.TaggedError<ConnectionError>()(
  "ServerConnectionError",
  {
    message: Schema.String,
    blocked: Schema.optionalKey(Schema.Boolean),
  },
) {}
export interface ConnectionState {
  readonly desired: boolean;
  readonly network: NetworkStatus;
  readonly phase: "available" | "offline" | "connecting" | "connected" | "retrying" | "blocked";
  readonly stage: "preparing" | "opening" | "synchronizing" | null;
  readonly attempt: number;
  readonly generation: number;
  readonly lastFailure: ConnectionError | null;
  readonly retryAt: number | null;
}
export function connectionProjectionPhase(
  state: ConnectionState,
): "synchronizing" | "disconnected" | "ready" {
  return state.phase === "connected"
    ? "ready"
    : state.phase === "connecting"
      ? "synchronizing"
      : "disconnected";
}
