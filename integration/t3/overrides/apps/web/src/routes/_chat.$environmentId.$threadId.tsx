import { createFileRoute } from "@tanstack/react-router";

import { LegacyThreadLinkRedirect } from "../components/LegacyThreadLinkRedirect";

export const Route = createFileRoute("/_chat/$environmentId/$threadId")({
  component: function LegacyThreadRoute() {
    return <LegacyThreadLinkRedirect {...Route.useParams()} />;
  },
});
