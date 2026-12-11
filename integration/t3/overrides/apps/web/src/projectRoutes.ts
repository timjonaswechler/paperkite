import type { ProjectId } from "@t3tools/contracts/single-server";

export function resolveProjectRouteId(
  key: string,
  projects: ReadonlyArray<{ readonly id: ProjectId }>,
): ProjectId | null {
  return projects.find((project) => project.id === key)?.id ?? null;
}
