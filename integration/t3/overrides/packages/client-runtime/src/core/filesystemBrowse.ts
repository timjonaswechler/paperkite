import type { FilesystemBrowseEntry } from "@t3tools/contracts";
import { scoreQueryMatch } from "@t3tools/shared/searchRanking";
import {
  canNavigateUp,
  getBrowseDirectoryPath,
  getBrowseLeafPathSegment,
  getBrowseParentPath,
  hasTrailingPathSeparator,
  isFilesystemBrowseQuery,
} from "./projectPaths.ts";

export function getFilesystemBrowsePath(query: string, platform = "", enabled = true) {
  const isBrowsing = enabled && isFilesystemBrowseQuery(query, platform);
  // A bare drive has no separator, so it would otherwise filter its own listing by "D:".
  const browseQuery = /^[a-zA-Z]:$/.test(query) ? `${query}\\` : query;
  const directoryPath = isBrowsing ? getBrowseDirectoryPath(browseQuery) : "";
  const filterQuery =
    isBrowsing && !hasTrailingPathSeparator(browseQuery)
      ? getBrowseLeafPathSegment(browseQuery)
      : "";
  const parentPath = isBrowsing ? getBrowseParentPath(directoryPath) : null;

  return {
    isBrowsing,
    directoryPath,
    filterQuery,
    parentPath,
    canBrowseUp: isBrowsing && canNavigateUp(directoryPath),
  };
}

export function filterFilesystemBrowseEntries(
  entries: ReadonlyArray<FilesystemBrowseEntry>,
  query: string,
) {
  // macOS Finder stores names decomposed (NFD), while typed text is composed (NFC).
  const normalizedQuery = query.normalize("NFC");
  const lowerQuery = query.toLowerCase();
  const lowerNormalizedQuery = normalizedQuery.toLowerCase();
  const showHidden = query.startsWith(".");
  const candidates = entries.filter((entry) => showHidden || !entry.name.startsWith("."));
  const visibleEntries =
    lowerQuery.length === 0
      ? candidates
      : candidates
          .map((entry) => {
            const options = {
              // Position penalties stay under 1000 for 255-character names, so tiers never overlap.
              query: lowerNormalizedQuery,
              exactBase: 0,
              prefixBase: 1000,
              boundaryBase: 2000,
              includesBase: 3000,
              fuzzyBase: 4000,
              boundaryMarkers: [" ", "-", "_", "."],
            };
            const rawScore = scoreQueryMatch({
              ...options,
              value: entry.name.toLowerCase(),
              query: lowerQuery,
            });
            const normalizedScore = scoreQueryMatch({
              ...options,
              value: entry.name.normalize("NFC").toLowerCase(),
            });
            const score =
              rawScore === null
                ? normalizedScore
                : normalizedScore === null
                  ? rawScore
                  : Math.min(rawScore, normalizedScore);
            return { entry, score };
          })
          .filter((match): match is { entry: FilesystemBrowseEntry; score: number } => {
            return match.score !== null;
          })
          .sort((left, right) => left.score - right.score)
          .map((match) => match.entry);
  const normalizedMatches = visibleEntries.filter(
    (entry) => entry.name.normalize("NFC") === normalizedQuery,
  );
  const exactEntry =
    query.length > 0
      ? (visibleEntries.find((entry) => entry.name === query) ??
        (normalizedMatches.length === 1 ? normalizedMatches[0] : null))
      : null;

  return { visibleEntries, exactEntry };
}

/** Shell-style Tab: a single match enters the directory, several extend to their common prefix. */
export function getFilesystemBrowseTabCompletion(
  visibleEntries: ReadonlyArray<FilesystemBrowseEntry>,
  filterQuery: string,
): { readonly name: string; readonly isComplete: boolean } | null {
  const lowerQuery = filterQuery.toLowerCase();
  const lowerNormalizedQuery = filterQuery.normalize("NFC").toLowerCase();
  const prefixEntries = visibleEntries.filter(
    (entry) =>
      entry.name.toLowerCase().startsWith(lowerQuery) ||
      entry.name.normalize("NFC").toLowerCase().startsWith(lowerNormalizedQuery),
  );
  const [first, ...rest] = prefixEntries;
  if (first === undefined) return null;
  if (rest.length === 0) return { name: first.name, isComplete: true };
  let prefix = Array.from(first.name);
  for (const entry of rest) {
    const characters = Array.from(entry.name);
    let length = 0;
    while (
      length < prefix.length &&
      prefix[length]?.toLowerCase() === characters[length]?.toLowerCase()
    )
      length += 1;
    prefix = prefix.slice(0, length);
  }
  const name = prefix.join("");
  const lowerName = name.toLowerCase();
  return lowerName.length > lowerQuery.length &&
    prefixEntries.every((entry) => entry.name.toLowerCase().startsWith(lowerName))
    ? { name, isComplete: false }
    : null;
}

export function createBrowseNavigationCoordinator() {
  let generation = 0;

  return {
    invalidate: () => {
      generation += 1;
    },
    run: async (load: () => Promise<void>, commit: () => void) => {
      const navigationGeneration = ++generation;
      await load();
      if (navigationGeneration !== generation) {
        return false;
      }
      commit();
      return true;
    },
  };
}
