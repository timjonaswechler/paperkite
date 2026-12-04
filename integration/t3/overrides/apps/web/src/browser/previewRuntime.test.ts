import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
const mocks = vi.hoisted(() => ({ capable: false, isElectron: false }));
vi.mock("~/env", () => ({
  get isElectron() {
    return mocks.isElectron;
  },
}));
vi.mock("~/state/entities", () => ({
  readServerSupportsServerBrowser: () => mocks.capable,
  useServerSupportsServerBrowser: () => mocks.capable,
}));
import {
  isPreviewAvailableFor,
  previewRuntimeFor,
  rendersServerTabNatively,
  usePreviewAvailable,
} from "./previewRuntime";

beforeEach(() => {
  mocks.capable = false;
  mocks.isElectron = false;
});
describe("single-server preview capability", () => {
  it("never fabricates a desktop fallback when server browser capability is absent", () => {
    expect(previewRuntimeFor()).toBeUndefined();
    expect(isPreviewAvailableFor()).toBe(false);
    expect(usePreviewAvailable()).toBe(false);
    mocks.isElectron = true;
    expect(previewRuntimeFor()).toBeUndefined();
  });
  it("uses the current server capability for reads and reactive availability", () => {
    mocks.capable = true;
    expect(previewRuntimeFor()).toBe("server");
    expect(isPreviewAvailableFor()).toBe(true);
    expect(usePreviewAvailable()).toBe(true);
  });
  it("recognizes native rendering only for a non-headless server tab in Electron", () => {
    expect(rendersServerTabNatively({ runtime: "server", headless: false })).toBe(false);
    mocks.isElectron = true;
    expect(rendersServerTabNatively({ runtime: "server", headless: false })).toBe(true);
    expect(rendersServerTabNatively({ runtime: "server", headless: true })).toBe(false);
    expect(rendersServerTabNatively({ runtime: "desktop" })).toBe(false);
    expect(rendersServerTabNatively(null)).toBe(false);
  });
});
