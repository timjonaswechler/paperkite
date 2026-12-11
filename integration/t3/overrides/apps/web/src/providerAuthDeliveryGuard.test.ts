import { describe, expect, it, vi } from "vite-plus/test";
import { stripRetiredProviderAuthDelivery } from "./providerAuthDeliveryGuard";

describe("retired provider delivery", () => {
  it("strips opaque old credentials without interpreting a destination or forwarding", () => {
    const state = { key: "keep-router-state" };
    const replaceState = vi.fn();
    expect(
      stripRetiredProviderAuthDelivery({
        location: {
          hash: "#codex-auth=%7B%22environmentId%22%3A%22foreign%22%2C%22callbackUrl%22%3A%22secret-code%22%7D",
          pathname: "/threads/chat",
          search: "?panel=files",
        },
        history: { state, replaceState },
      }),
    ).toBe(true);
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(state, "", "/threads/chat?panel=files");
  });

  it.each(["", "#message-42", "#codex-authentic=false"])(
    "leaves ordinary fragment %s unchanged",
    (hash) => {
      const replaceState = vi.fn();
      expect(
        stripRetiredProviderAuthDelivery({
          location: { hash, pathname: "/", search: "" },
          history: { state: null, replaceState },
        }),
      ).toBe(false);
      expect(replaceState).not.toHaveBeenCalled();
    },
  );
});
