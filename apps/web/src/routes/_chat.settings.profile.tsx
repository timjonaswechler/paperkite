import { createFileRoute } from "@tanstack/react-router";
import { ProfileSettingsPanel } from "../paperkite/documents/ProfileSettingsPanel";

export const Route = createFileRoute("/_chat/settings/profile")({
  component: ProfileSettingsPanel,
});
