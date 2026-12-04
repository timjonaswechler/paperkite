import { ThreadId, type BrowserLinkTarget } from "@t3tools/contracts/single-server";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
const mocks = vi.hoisted(() => {
  const settings: { browserLinkTarget: BrowserLinkTarget } = { browserLinkTarget: "system" };
  return { settings, capable: true, permitted: true };
});
vi.mock("~/hooks/useSettings", () => ({
  ensureClientSettingsHydrated: vi.fn(async () => undefined),
  getClientSettings: () => mocks.settings,
}));
vi.mock("~/state/session", () => ({ readServerScope: () => mocks.permitted }));
vi.mock("./previewRuntime", () => ({ isPreviewAvailableFor: () => mocks.capable }));
import { canOpenLinksInApp, resolveLinkTarget } from "./browserLinkTarget";
const click = { metaKey: false, ctrlKey: false };
beforeEach(() => {
  mocks.capable = true;
  mocks.permitted = true;
});
describe("browser link target", () => {
  it("leaves non-web schemes to the shell", () => {
    for (const url of ["mailto:someone@example.com", "vscode://file/x", "not a url"]) {
      expect(resolveLinkTarget({ url, event: click, preference: "app", canOpenInApp: true })).toBe(
        "system",
      );
    }
  });
  it("requires a thread, actual server capability and preview permission", () => {
    const ref = { threadId: ThreadId.make("raw:thread") };
    expect(canOpenLinksInApp(ref)).toBe(true);
    expect(canOpenLinksInApp(null)).toBe(false);
    expect(canOpenLinksInApp(undefined)).toBe(false);
    mocks.permitted = false;
    expect(canOpenLinksInApp(ref)).toBe(false);
    mocks.permitted = true;
    mocks.capable = false;
    expect(canOpenLinksInApp(ref)).toBe(false);
  });
});
