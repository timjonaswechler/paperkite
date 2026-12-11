import { createFileRoute, Navigate } from "@tanstack/react-router";
import { T } from "gt-react";

import { Empty, EmptyHeader, EmptyTitle } from "../components/ui/empty";
import { SidebarInset } from "../components/ui/sidebar";
import { resolveProjectRouteId } from "../projectRoutes";
import { useProjects, useServerShellBootstrapped } from "../state/entities";

export const Route = createFileRoute("/projects/$projectKey")({
  component: function ProjectLinkRoute() {
    const { projectKey } = Route.useParams();

    const projects = useProjects();
    const ready = useServerShellBootstrapped();
    const projectId = resolveProjectRouteId(projectKey, projects);
    if (projectId !== null) {
      return <Navigate to="/settings/projects" search={{ project: projectId }} replace />;
    }
    if (!ready) return null;
    return (
      <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyTitle>
              <T>Could not open the link</T>
            </EmptyTitle>
          </EmptyHeader>
        </Empty>
      </SidebarInset>
    );
  },
});
