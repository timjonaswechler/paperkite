import { createFileRoute } from "@tanstack/react-router";

import { LegacyThreadLinkRedirect } from "../components/LegacyThreadLinkRedirect";

export const Route = createFileRoute("/threads/$environmentId/$threadId")({
  component: function LegacyCopiedThreadRoute() {
    return <LegacyThreadLinkRedirect {...Route.useParams()} />;
  },
});
