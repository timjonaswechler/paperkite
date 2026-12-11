import { RegistryContext } from "@effect/atom-react";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { DEFAULT_SERVER_SETTINGS, ProjectId } from "@t3tools/contracts/single-server";

import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import type { Project } from "../../types";

const state = vi.hoisted(() => ({
  projects: [] as Project[],
  update:
    vi.fn<
      (request: {
        projectId: ProjectId;
        title?: string;
        archived?: boolean;
        faviconPath?: string | null;
        projectIcon?: unknown;
      }) => Promise<AsyncResult.Success<void>>
    >(),
  delete:
    vi.fn<
      (request: { projectId: ProjectId; force?: boolean }) => Promise<AsyncResult.Success<void>>
    >(),
  confirm: vi.fn<() => Promise<boolean>>(),
  releaseUploads: vi.fn(),
}));

vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useServer: (() => server) as never,
}));
vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => state.projects) as never,
  useThreadShells: () => [],

  waitForProjectRemoval: async () => true,
}));
// Permission checks are an external dependency here: even an allowed target must not broaden UI ownership.
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readServerScope: () => true,
  useServerScope: () => true,
}));
vi.mock(import("~/state/projects"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    projectCommands: {
      ...actual.projectCommands,
      update: "update",
      delete: "delete",
    } as unknown as typeof actual.projectCommands,
  };
});
vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: "update" | "delete") => state[command]) as never,
}));
vi.mock(import("~/hooks/useSettings"), async (original) => ({
  ...(await original()),
  useClientSettings: ((selector?: (settings: typeof DEFAULT_CLIENT_SETTINGS) => unknown) =>
    selector ? selector(DEFAULT_CLIENT_SETTINGS) : DEFAULT_CLIENT_SETTINGS) as never,
}));
vi.mock(import("~/localApi"), async (original) => ({
  ...(await original()),
  readLocalApi: (() => ({ dialogs: { confirm: state.confirm } })) as never,
}));
vi.mock(import("~/lib/composerDraftUploads"), async (original) => ({
  ...(await original()),
  releaseProjectDraftUploads: state.releaseUploads,
}));
vi.mock(import("./ProjectDefaultsSettings"), () => ({
  ProjectDefaultsSettings: () => <></>,
  WorktreeSubmodulesRow: () => null,
}));
vi.mock(import("./ProjectActionsSettings"), () => ({ ProjectActionsSettings: () => <></> }));

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { ProjectSettingsPanel } from "./ProjectSettingsPanel";
import { validateSettingsScopeSearch } from "./settingsScope";
import { retainSettingsScope, validateSettingsRouteSearch } from "./settingsScopeNavigation";

const server = {
  label: "Paperkite",
  connection: { phase: "connected" },
  serverConfig: {
    keybindings: DEFAULT_RESOLVED_KEYBINDINGS,
    settings: DEFAULT_SERVER_SETTINGS,
    environment: {
      platform: { machine: "server" },
      capabilities: { projectOrganization: true },
    },
  },
};

function setup() {
  vi.clearAllMocks();
  state.projects = ["project", "second"].map((id) => ({
    id: ProjectId.make(id),
    title: "Same folder",
    workspaceRoot: "/work/folder",
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
  }));
  state.update.mockResolvedValue(AsyncResult.success(undefined));
  state.delete.mockResolvedValue(AsyncResult.success(undefined));
  state.confirm.mockResolvedValue(true);
}

async function mountPanel(search: Record<string, string | boolean> = { project: "project" }) {
  const root = createRootRoute();
  const settings = createRoute({
    getParentRoute: () => root,
    path: "settings",
    validateSearch: validateSettingsRouteSearch,
    search: { middlewares: [retainSettingsScope] },
  });
  const projects = createRoute({
    getParentRoute: () => settings,
    path: "projects",
    component: () => {
      const value = validateSettingsScopeSearch(projects.useSearch());
      return value.project && !value.unsupportedScope ? (
        <ProjectSettingsPanel projectKey={value.project} />
      ) : null;
    },
  });
  const query = new URLSearchParams(
    Object.entries(search).flatMap(([key, value]) =>
      value === undefined ? [] : [[key, String(value)]],
    ),
  );
  const router = createRouter({
    routeTree: root.addChildren([settings.addChildren([projects])]),
    history: createMemoryHistory({ initialEntries: [`/settings/projects?${query}`] }),
  });
  await router.load();
  return render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <RouterProvider router={router} />
    </RegistryContext.Provider>,
    { router: false }, // The fixture owns settings validation and scope-retention middleware.
  );
}

it("renames and archives only the selected raw project, not another in the same folder", async () => {
  setup();
  await using screen = await mountPanel();
  await userEvent.fill(screen.getByRole("textbox", { name: "Project name" }), "Renamed");
  await userEvent.keyboard("{Enter}");
  await userEvent.click(page.getByRole("button", { name: "Archive", exact: true }));
  expect(state.update.mock.calls.map(([request]) => request)).toEqual([
    { projectId: ProjectId.make("project"), title: "Renamed" },
    { projectId: ProjectId.make("project"), archived: true },
  ]);
});

it.each([
  { project: "project", machine: "old-server" },
  { project: "old-server:project" },
  { project: "primary:project" },
  { project: "project", checkout: "old-server:/work/folder" },
])("does not expose a mutation for a historical foreign target: %j", async (search) => {
  setup();
  await using screen = await mountPanel(search);
  await expect
    .element(screen.getByRole("textbox", { name: "Project name" }))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "Remove project", exact: true }))
    .not.toBeInTheDocument();
  expect(state.update).not.toHaveBeenCalled();
  expect(state.delete).not.toHaveBeenCalled();
  expect(state.releaseUploads).not.toHaveBeenCalled();
});

it("removes only the current project and explicitly clears its settings selection", async () => {
  setup();
  await using screen = await mountPanel();
  await userEvent.click(screen.getByRole("button", { name: "Remove project", exact: true }));
  await vi.waitFor(() => expect(state.delete).toHaveBeenCalledOnce());
  expect(state.delete).toHaveBeenCalledWith({
    projectId: ProjectId.make("project"),
    force: true,
  });
  await expect
    .element(screen.getByRole("textbox", { name: "Project name" }))
    .not.toBeInTheDocument();
  expect(state.releaseUploads).toHaveBeenCalledWith({ projectId: ProjectId.make("project") }, []);
});

it("restores a renamed local scratch project's built-in name and icon", async () => {
  setup();
  state.projects = state.projects.map((project) => ({
    ...project,
    isScratch: true,
    title: "Notes",
    workspaceRoot: "/scratch",
  }));
  await using screen = await mountPanel();
  await userEvent.click(screen.getByRole("button", { name: "Reset project name to default" }));
  await userEvent.click(screen.getByRole("button", { name: "Reset project icon to default" }));
  expect(state.update.mock.calls.map(([request]) => request)).toEqual([
    {
      projectId: ProjectId.make("project"),
      title: "No project",
    },
    {
      projectId: ProjectId.make("project"),
      faviconPath: null,
      projectIcon: { kind: "lucide", name: "message-square-dashed", color: "gray" },
    },
  ]);
});
