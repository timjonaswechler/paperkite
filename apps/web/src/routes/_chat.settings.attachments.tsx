import { createFileRoute } from "@tanstack/react-router";
import { AttachmentSettingsPanel } from "../paperkite/documents/AttachmentLibrary";

export const Route = createFileRoute("/_chat/settings/attachments")({
  component: AttachmentSettingsPanel,
});
