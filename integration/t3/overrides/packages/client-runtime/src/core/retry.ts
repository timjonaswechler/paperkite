export function retryDelayMs(failureCount: number, random: number): number {
  const ceiling = Math.min(300_000, 1_000 * 2 ** (failureCount + 1));
  return Math.round(ceiling / 2 + (ceiling / 2) * random);
}
