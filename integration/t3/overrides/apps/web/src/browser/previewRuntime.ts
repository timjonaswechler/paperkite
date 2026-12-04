import type { PreviewRuntime, PreviewSessionSnapshot } from "@t3tools/contracts/single-server";
import { isElectron } from "~/env";
import { readServerSupportsServerBrowser, useServerSupportsServerBrowser } from "~/state/entities";

export function previewRuntimeFor(): PreviewRuntime | undefined {
  return readServerSupportsServerBrowser() ? "server" : undefined;
}
export function isPreviewAvailableFor(): boolean {
  return readServerSupportsServerBrowser();
}
export function usePreviewAvailable(): boolean {
  return useServerSupportsServerBrowser();
}
export function rendersServerTabNatively(
  snapshot: Pick<PreviewSessionSnapshot, "runtime" | "headless"> | null | undefined,
): boolean {
  return isElectron && snapshot?.runtime === "server" && !snapshot.headless;
}
