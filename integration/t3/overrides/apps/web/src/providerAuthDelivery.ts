import { msg } from "gt-react";
import { toastManager } from "./components/ui/toast";
import { m } from "./i18n/messages";
import { retiredProviderAuthDelivery } from "./providerAuthDeliveryGuard";

/** Local provider sign-in stays in provider settings; desktop handoff is unsupported. */
export function startProviderAuthDelivery(): void {
  if (!retiredProviderAuthDelivery) return;
  toastManager.add({
    type: "error",
    title: m(msg("ChatGPT sign-in couldn’t finish")),
    description: m(msg("Complete sign-in from this server’s provider settings.")),
  });
}
