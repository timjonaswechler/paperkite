import { ProjectId } from "@t3tools/contracts/single-server";
import { expect, it } from "vite-plus/test";
import { resolveProjectRouteId } from "./projectRoutes";
it("looks up only exact raw project IDs, never old qualified IDs or folder paths", () => {
  const projects = [{ id: ProjectId.make("project:#/with %?") }, { id: ProjectId.make("second") }];
  expect(resolveProjectRouteId("project:#/with %?", projects)).toBe(projects[0]!.id);
  for (const stale of [
    "local:project:#/with %?",
    "foreign:project:#/with %?",
    "local:/work/my folder",
    "/work/my folder",
    "missing",
  ])
    expect(resolveProjectRouteId(stale, projects)).toBeNull();
  expect(resolveProjectRouteId("local:project", [{ id: ProjectId.make("local:project") }])).toBe(
    "local:project",
  );
});
