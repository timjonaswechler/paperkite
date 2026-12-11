export function shouldShowOpenInPicker(input: {
  readonly activeProjectName: string | undefined;
}): boolean {
  return Boolean(input.activeProjectName);
}

/** Editor names and icons describe the server where the application is installed. */
export function serverEditorPlatform(os: string | undefined): string {
  if (os === "darwin") return "MacIntel";
  if (os === "windows") return "Win32";
  if (os === "linux") return "Linux";
  return "";
}

export type FileManagerAction = "open" | "reveal" | "unavailable";

/** A file needs reveal support; unsettled file metadata must not launch a file manager. */
export function fileManagerActionForPath(input: {
  readonly isFolder: boolean;
  readonly isSettled: boolean;
  readonly canReveal: boolean;
}): FileManagerAction {
  if (input.isFolder) return "open";
  return input.isSettled && input.canReveal ? "reveal" : "unavailable";
}
