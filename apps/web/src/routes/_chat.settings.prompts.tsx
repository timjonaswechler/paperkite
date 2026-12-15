import { createFileRoute } from "@tanstack/react-router";
import { PromptSettingsPanel } from "../paperkite/PromptSettingsPanel";

export const Route = createFileRoute("/_chat/settings/prompts")({
  component: PromptSettingsPanel,
});
