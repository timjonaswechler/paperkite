export function createServerClock() {
  let offset: number | undefined;
  /**
   * The host stamped `serverTimeMs` between the request and its reply, so the
   * offset lies within that window. Keep the one nearest 0, so clocks that agree
   * read as 0 instead of shifting every timer by network latency.
   */
  function recordServerClock(sample: {
    readonly serverTimeMs: number | undefined;
    readonly requestedAtMs: number;
    readonly receivedAtMs: number;
  }): void {
    const { serverTimeMs, requestedAtMs, receivedAtMs } = sample;
    if (serverTimeMs === undefined || !Number.isFinite(serverTimeMs)) {
      offset = undefined;
      return;
    }
    offset =
      serverTimeMs > receivedAtMs
        ? serverTimeMs - receivedAtMs
        : serverTimeMs < requestedAtMs
          ? serverTimeMs - requestedAtMs
          : 0;
  }

  /**
   * A timestamp stamped by the host is never in its own future, so it gives a
   * lower bound on the host's clock. Raises a stale negative offset (for example
   * when a VM or WSL clock catches up after host sleep) without shifting a clock
   * that already agrees.
   */
  function observeServerTime(serverTimeMs: number, receivedAtMs: number): void {
    const currentOffset = offset;
    if (
      currentOffset === undefined ||
      !Number.isFinite(serverTimeMs) ||
      !Number.isFinite(receivedAtMs)
    ) {
      return;
    }
    if (receivedAtMs + currentOffset >= serverTimeMs) return;
    offset = serverTimeMs - receivedAtMs;
  }

  /** Converts client epoch milliseconds to the environment's clock. */
  function toServerClock(clientMs: number): number {
    return clientMs + (offset ?? 0);
  }

  return { recordServerClock, observeServerTime, toServerClock };
}
