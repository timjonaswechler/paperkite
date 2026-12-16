import { createFileRoute } from "@tanstack/react-router";
import { TemplateSettingsPanel } from "../paperkite/documents/TemplateImport";

export const Route = createFileRoute("/_chat/settings/document-templates")({
  component: TemplateSettingsPanel,
});
