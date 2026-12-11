import { ProjectId, ProviderInstanceId, ScheduledTaskId } from "@t3tools/contracts/single-server";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
} from "@tanstack/react-router";
import { describe, expect, it } from "vite-plus/test";

import { resolveSettingsScope, type SettingsProject } from "./settingsScope";
import { validateProviderSettingsSearch } from "./providerSettingsSearch";
import { retainSettingsScope, validateSettingsRouteSearch } from "./settingsScopeNavigation";

import { validateScheduledTasksSearch } from "./scheduledTasksSettings.logic";

const projectSearch = { project: "raw:project" };
const selectedProject: SettingsProject = {
  id: ProjectId.make(projectSearch.project),
  projectKey: projectSearch.project,
  displayName: "Project",
  title: "Project",
  workspaceRoot: "/work/project",
  defaultModelSelection: null,
  scripts: [],
  createdAt: "2026-09-07T00:00:00.000Z",
  updatedAt: "2026-09-07T00:00:00.000Z",
};

function createSettingsRouter(initialEntry = "/settings/general") {
  const root = createRootRoute();
  const settings = createRoute({
    getParentRoute: () => root,
    path: "settings",
    validateSearch: validateSettingsRouteSearch,
    search: { middlewares: [retainSettingsScope] },
    beforeLoad: ({ location }) => {
      if (location.pathname === "/settings") {
        throw redirect({ to: "/settings/general", replace: true });
      }
    },
  });
  const general = createRoute({ getParentRoute: () => settings, path: "general" });
  const projects = createRoute({ getParentRoute: () => settings, path: "projects" });
  const browser = createRoute({ getParentRoute: () => settings, path: "browser" });
  const threads = createRoute({ getParentRoute: () => settings, path: "threads" });
  const providers = createRoute({
    getParentRoute: () => settings,
    path: "providers",
    validateSearch: validateProviderSettingsSearch,
  });
  const scheduledTasks = createRoute({
    getParentRoute: () => settings,
    path: "scheduled-tasks",
    validateSearch: validateScheduledTasksSearch,
  });
  const legacyProject = createRoute({
    getParentRoute: () => root,
    path: "projects/$projectKey",
    beforeLoad: ({ params }) => {
      throw redirect({
        to: "/settings/projects",
        search: { project: params.projectKey },
        replace: true,
      });
    },
  });
  return createRouter({
    routeTree: root.addChildren([
      settings.addChildren([general, projects, browser, threads, providers, scheduledTasks]),
      legacyProject,
    ]),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  });
}

describe("settings scope navigation", () => {
  it("clears project scope when selecting server defaults", async () => {
    const router = createSettingsRouter();
    await router.navigate({ to: "/settings/general", search: projectSearch, hash: "old-setting" });
    await router.navigate({
      to: "/settings/general",
      search: { project: undefined, unsupportedScope: undefined },
      hash: "",
    });
    expect(router.state.location.search).toEqual({});
    expect(router.state.location.hash).toBe("");
  });
  it("preserves the project through category and settings-search navigation", async () => {
    const router = createSettingsRouter();
    await router.navigate({ to: "/settings/general", search: projectSearch, hash: "new-threads" });
    await router.navigate({ to: "/settings/browser", hash: "", replace: true });
    expect(router.state.location.search).toEqual(projectSearch);
    expect(router.state.location.hash).toBe("");
    await router.navigate({ to: "/settings/threads", hash: "fallback-model" });
    expect(router.state.location.search).toEqual(projectSearch);
    expect(router.state.location.hash).toBe("fallback-model");
    await router.navigate({ to: "/settings/projects", hash: "project-defaults" });
    expect(router.state.location.search).toEqual(projectSearch);
  });
  it.each(["/settings/projects", "/settings/scheduled-tasks"] as const)(
    "keeps %s while selecting project or server scope from the shared layout",
    async (to) => {
      const router = createSettingsRouter();
      await router.navigate({ to, search: projectSearch });
      const another = { project: "another-project" };
      await router.navigate({
        from: "/settings",
        to: router.state.location.pathname,
        search: () => another,
        replace: true,
        hashScrollIntoView: false,
      });
      expect(router.state.location.pathname).toBe(to);
      expect(router.state.location.search).toEqual(another);
      expect(router.state.redirect).toBeUndefined();
      await router.navigate({
        from: "/settings",
        to: router.state.location.pathname,
        search: () => ({ project: undefined, unsupportedScope: undefined }),
        hash: "",
        resetScroll: false,
      });
      expect(router.state.location.pathname).toBe(to);
      expect(router.state.location.search).toEqual({});
      expect(router.state.location.hash).toBe("");
      await router.navigate({
        from: "/settings",
        to: router.state.location.pathname,
        search: () => projectSearch,
        hash: "requested-setting",
      });
      expect(router.state.location.pathname).toBe(to);
      expect(router.state.location.search).toEqual(projectSearch);
      expect(router.state.location.hash).toBe("requested-setting");
    },
  );
  it("honors an ordinary provider instance and drops only its focus on category navigation", async () => {
    const router = createSettingsRouter();
    await router.navigate({ to: "/settings/general", search: projectSearch });
    await router.navigate({
      to: "/settings/providers",
      search: { instanceId: ProviderInstanceId.make("codex-work") },
    });
    expect(router.state.matches.at(-1)?.search).toEqual({
      ...projectSearch,
      instanceId: "codex-work",
    });
    await router.navigate({ to: "/settings/general", hash: "" });
    expect(router.state.location.search).toEqual(projectSearch);
  });
  it("keeps an initially loaded qualified provider URL unavailable instead of selecting a local provider", async () => {
    const router = createSettingsRouter(
      "/settings/providers?environmentId=retired-server&instanceId=codex-work",
    );
    await router.load();
    const rejection = router.state.redirect;
    expect(rejection).toBeDefined();
    await router.navigate(rejection!.options);
    expect(router.state.matches.at(-1)?.search).toEqual({
      unsupportedScope: true,
      instanceId: "codex-work",
    });
    expect(
      resolveSettingsScope(router.state.matches.at(-1)?.search ?? {}, [selectedProject]).kind,
    ).toBe("unavailable");
    await router.navigate({ to: "/settings/general" });
    expect(router.state.location.search).toEqual({ unsupportedScope: true });
  });
  it("retains an explicit unavailable project rather than reviving the previous selection", async () => {
    const router = createSettingsRouter();
    await router.navigate({ to: "/settings/general", search: projectSearch });
    await router.navigate({ to: "/settings/general", search: { project: "removed" } });
    expect(router.state.location.search).toEqual({ project: "removed" });
    expect(resolveSettingsScope(router.state.location.search, [selectedProject]).kind).toBe(
      "unavailable",
    );
  });
  it("preserves escaped raw project identifiers across reload and browser history", async () => {
    const router = createSettingsRouter();
    const selected = { project: "raw:id / folder" };
    await router.navigate({ to: "/settings/general", search: selected });
    const href = router.state.location.href;
    await router.navigate({ to: "/settings/general", search: { project: "another" } });
    router.history.back();
    await router.load();
    expect(router.state.location.search).toEqual(selected);
    const reloaded = createSettingsRouter(href);
    await reloaded.load();
    expect(reloaded.state.location.search).toEqual(selected);
    await reloaded.navigate({ to: "/settings/browser", hash: "browser-profiles" });
    expect(reloaded.state.location.search).toEqual(selected);
  });
  it("redirects a raw project link without carrying the prior project scope", async () => {
    const router = createSettingsRouter();
    await router.navigate({ to: "/settings/general", search: projectSearch });
    await router.navigate({ to: "/projects/$projectKey", params: { projectKey: "next-project" } });
    expect(router.state.redirect).toBeDefined();
    await router.navigate(router.state.redirect!.options);
    expect(router.state.location.pathname).toBe("/settings/projects");
    expect(router.state.location.search).toEqual({ project: "next-project" });
  });
  it("keeps project scope through the settings index redirect", async () => {
    const router = createSettingsRouter();
    await router.navigate({ to: "/settings", search: projectSearch });
    expect(router.state.redirect).toBeDefined();
    await router.navigate(router.state.redirect!.options);
    expect(router.state.location.pathname).toBe("/settings/general");
    expect(router.state.location.search).toEqual(projectSearch);
  });
});
describe("scheduled task scope navigation", () => {
  it("opens an ordinary task link in the current scope, then clears the task when changing filters", async () => {
    const router = createSettingsRouter();
    await router.navigate({ to: "/settings/general", search: projectSearch });
    await router.navigate({
      to: "/settings/scheduled-tasks",
      search: { taskId: ScheduledTaskId.make("task-1") },
    });
    expect(router.state.matches.at(-1)?.search).toEqual({ ...projectSearch, taskId: "task-1" });
    await router.navigate({
      from: "/settings",
      to: router.state.location.pathname,
      search: () => ({ project: undefined, unsupportedScope: undefined }),
    });
    expect(router.state.matches.at(-1)?.search).toEqual({});
  });
});
