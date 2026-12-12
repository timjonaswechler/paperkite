import { usesChatGptSharing } from "@t3tools/shared/usageLimits";
import { T, Var } from "gt-react";
import { useState } from "react";
import { useServer, useServerProviders } from "../../state/environments";
import { OpenAI } from "../Icons";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { ChatGptUsageButton } from "./ChatGptUsageButton";
const STORAGE_KEY = "paperkite:single-server-v2:chatgpt-sharing-welcome:v1";
function readAcknowledgedProfiles(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(value)
      ? value.filter((key): key is string => typeof key === "string")
      : [];
  } catch {
    return [];
  }
}
export function ChatGptWelcomeCoordinator() {
  const server = useServer();
  const providers = useServerProviders();
  const [acknowledged, setAcknowledged] = useState(readAcknowledgedProfiles);
  const profiles =
    server.connection.phase !== "connected"
      ? []
      : providers.filter(usesChatGptSharing).map((provider) => ({
          key: JSON.stringify([
            provider.instanceId,
            provider.auth.profileId ?? provider.auth.email ?? "default",
          ]),
          environmentLabel: server.label,
          providerName: provider.displayName ?? "Codex",
        }));
  const next = profiles.find((profile) => !acknowledged.includes(profile.key));
  const dismiss = () => {
    if (!next) return;
    const updated = [...acknowledged, next.key];
    setAcknowledged(updated);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {}
  };
  return (
    <Dialog
      open={next !== undefined}
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <OpenAI className="mb-2 size-8" aria-hidden="true" />
          <DialogTitle>
            <T>Your ChatGPT plan is connected</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Eligible usage in Paperkite uses your ChatGPT plan. Manage your shared usage and any
              credit settings in ChatGPT.
            </T>
          </DialogDescription>
          <p className="text-xs text-muted-foreground">
            <T>
              <Var>{next?.providerName}</Var> on <Var>{next?.environmentLabel}</Var>
            </T>
          </p>
        </DialogHeader>
        <DialogFooter>
          <ChatGptUsageButton />
          <Button onClick={dismiss}>
            <T>Continue</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
