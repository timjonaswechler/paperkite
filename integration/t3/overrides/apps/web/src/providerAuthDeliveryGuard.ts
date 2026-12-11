interface DeliveryWindow {
  readonly location: { readonly hash: string; readonly pathname: string; readonly search: string };
  readonly history: {
    readonly state: unknown;
    replaceState(data: unknown, unused: string, url: string): void;
  };
}

/** Retired desktop codes never reach routing, tracing, persistence or an RPC. */
export function stripRetiredProviderAuthDelivery(browser: DeliveryWindow): boolean {
  if (!browser.location.hash.startsWith("#codex-auth=")) return false;
  browser.history.replaceState(
    browser.history.state,
    "",
    browser.location.pathname + browser.location.search,
  );
  return true;
}

export const retiredProviderAuthDelivery =
  typeof window !== "undefined" && stripRetiredProviderAuthDelivery(window);
