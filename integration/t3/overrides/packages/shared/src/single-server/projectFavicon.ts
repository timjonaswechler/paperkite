import { projectFaviconRevision } from "../projectFavicon.ts";
export { isProjectFaviconFallbackUrl } from "../projectFavicon.ts";

export function getProjectFaviconResourceKey(
  workspaceRoot: string,
  faviconPath?: string | null,
): string {
  return JSON.stringify([workspaceRoot, faviconPath || null]);
}
export function getProjectFaviconCacheKey(workspaceRoot: string, url: string): string {
  return JSON.stringify([workspaceRoot, projectFaviconRevision(url)]);
}
