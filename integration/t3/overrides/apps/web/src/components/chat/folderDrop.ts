export function resolveDroppedFolderPath(
  folder: File,
  getPathForFile: ((file: File) => string) | undefined,
): string | null {
  const path = getPathForFile?.(folder);
  return typeof path === "string" && path.length > 0 ? path : null;
}
export async function resolveDroppedServerFolder(
  folder: File,
  getPathForFile: ((file: File) => string) | undefined,
  isServerDirectory: (path: string) => Promise<boolean>,
): Promise<string | null> {
  const path = resolveDroppedFolderPath(folder, getPathForFile);
  return path !== null && (await isServerDirectory(path)) ? path : null;
}
