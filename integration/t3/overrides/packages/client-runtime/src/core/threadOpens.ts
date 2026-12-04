export function claimThreadOpenAtKey<Key>(
  sent: Map<Key, number>,
  local: Map<Key, number>,
  key: Key,
  now: number,
  dedupeMs: number,
): boolean {
  local.set(key, now);
  if (now - (sent.get(key) ?? Number.NEGATIVE_INFINITY) < dedupeMs) return false;
  sent.set(key, now);
  return true;
}
