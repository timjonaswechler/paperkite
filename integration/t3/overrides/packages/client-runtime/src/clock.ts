import type { EnvironmentId } from "@t3tools/contracts";
import { createServerClock } from "./core/serverClock.ts";
export * from "./core/renderClock.ts";
const clocks = new Map<EnvironmentId, ReturnType<typeof createServerClock>>();
export function recordServerClock(
  environmentId: EnvironmentId,
  sample: Parameters<ReturnType<typeof createServerClock>["recordServerClock"]>[0],
) {
  if (sample.serverTimeMs === undefined || !Number.isFinite(sample.serverTimeMs)) {
    clocks.delete(environmentId);
    return;
  }
  let clock = clocks.get(environmentId);
  if (clock === undefined) {
    clock = createServerClock();
    clocks.set(environmentId, clock);
  }
  clock.recordServerClock(sample);
}
export function observeServerTime(
  environmentId: EnvironmentId,
  serverTimeMs: number,
  receivedAtMs: number,
) {
  clocks.get(environmentId)?.observeServerTime(serverTimeMs, receivedAtMs);
}
export function toServerClock(environmentId: EnvironmentId, clientMs: number) {
  return clocks.get(environmentId)?.toServerClock(clientMs) ?? clientMs;
}
