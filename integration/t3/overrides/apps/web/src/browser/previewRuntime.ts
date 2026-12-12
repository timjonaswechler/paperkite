import type { PreviewRuntime } from "@t3tools/contracts/single-server";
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
