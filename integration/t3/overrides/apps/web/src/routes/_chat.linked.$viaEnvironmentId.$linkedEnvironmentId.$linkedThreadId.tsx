import { createFileRoute } from "@tanstack/react-router";
import { LegacyThreadLinkRedirect } from "../components/LegacyThreadLinkRedirect";
export const Route = createFileRoute(
  "/_chat/linked/$viaEnvironmentId/$linkedEnvironmentId/$linkedThreadId",
)({ component: LegacyThreadLinkRedirect });
