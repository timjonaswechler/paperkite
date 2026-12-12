import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
const mocks = vi.hoisted(() => ({ capable: false }));
vi.mock("~/state/entities", () => ({
  readServerSupportsServerBrowser: () => mocks.capable,
  useServerSupportsServerBrowser: () => mocks.capable,
}));
import { isPreviewAvailableFor, previewRuntimeFor, usePreviewAvailable } from "./previewRuntime";

beforeEach(() => {
  mocks.capable = false;
});
describe("single-server preview capability", () => {
  it("never fabricates a desktop fallback when server browser capability is absent", () => {
    expect(previewRuntimeFor()).toBeUndefined();
    expect(isPreviewAvailableFor()).toBe(false);
    expect(usePreviewAvailable()).toBe(false);
  });
  it("uses the current server capability for reads and reactive availability", () => {
    mocks.capable = true;
    expect(previewRuntimeFor()).toBe("server");
    expect(isPreviewAvailableFor()).toBe(true);
    expect(usePreviewAvailable()).toBe(true);
  });
});
