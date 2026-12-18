import { createFileRoute, useLocation, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { NoProjectsHero } from "../components/NoProjectsHero";
import { WelcomePage } from "../components/onboarding/WelcomePage";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { ApplicationWorkspace } from "../paperkite/ApplicationWorkspace";
import { FirstStart } from "../paperkite/FirstStart";

export const Route = createFileRoute("/welcome")({
  component: WelcomeRouteView,
});

function WelcomeRouteView() {
  const navigate = useNavigate();

  // The root can remount this pending outlet after navigation; do not reopen setup.
  const isWelcomeRoute = useLocation({
    select: (location) => location.pathname === "/welcome",
  });
  const [dismissed, setDismissed] = useState(false);
  const openNewThread = useNewThreadHandler();
  const agents = useLocation({ select: (location) => location.hash === "agents" });
  if (!isWelcomeRoute) return <NoProjectsHero />;
  if (!agents) return <ApplicationWorkspace background={false} welcome={FirstStart} />;
  if (dismissed) return <NoProjectsHero />;
  return (
    <WelcomePage
      onDone={async (projectRef) => {
        if (projectRef !== undefined) {
          setDismissed(true);
          await openNewThread(projectRef, { replace: true }).catch(() =>
            navigate({ to: "/", replace: true }),
          );
          return;
        }
        await navigate({ to: "/welcome", replace: true });
      }}
    />
  );
}
