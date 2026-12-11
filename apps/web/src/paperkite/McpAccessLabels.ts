import type { AuthMcpClientAccess } from "@t3tools/contracts";
import { msg } from "gt-react";
import { EyeIcon, type LucideIcon } from "lucide-react";
import { runtimeModeConfig } from "../components/chat/runtimeModeConfig";

// Historical link-request labels are presentation metadata, not an OAuth approval surface.
export const accessConfig: Record<
  AuthMcpClientAccess,
  {
    readonly label: string;
    readonly description: string;
    readonly icon: LucideIcon;
  }
> = {
  "read-only": {
    label: msg("Read only"),
    description: msg("Read projects and threads. Cannot start, message or change anything."),
    icon: EyeIcon,
  },
  ...runtimeModeConfig,
};
