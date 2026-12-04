import { ProjectId, ServerConfig } from "@t3tools/contracts/single-server";
import * as Schema from "effect/Schema";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ensureClientSettingsHydrated, persistClientSettingsPatch } from "../../hooks/useSettings";
import type { ServerPresentation } from "../../state/environments";
import { validateSettingsScopeSearch } from "./settingsScope";
import type { Project } from "../../types";

const config = Schema.decodeSync(ServerConfig)({
  environment: {
    label: "Desk",
    platform: { os: "linux", arch: "x64" },
    serverVersion: "1.0.0",
    capabilities: {},
  },
  auth: {
    policy: "unsafe-no-auth",
    bootstrapMethods: [],
    sessionMethods: [],
    sessionCookieName: "test",
  },
  cwd: "/workspace/test",
  keybindingsConfigPath: "/workspace/keybindings.json",
  keybindings: [],
  issues: [],
  providers: [],
  availableEditors: [],
  observability: {
    logsDirectoryPath: "/workspace/logs",
    localTracingEnabled: false,
    otlpTracesEnabled: false,
    otlpMetricsEnabled: false,
  },
  settings: {},
});
const current: ServerPresentation = {
  label: "Desk",
  displayUrl: window.location.origin,
  connection: {
    desired: true,
    network: "online",
    phase: "connected",
    stage: null,
    attempt: 0,
    generation: 1,
    lastFailure: null,
    retryAt: null,
  },
  serverConfig: config,
  environment: config.environment,
};
const projects: Project[] = [
  {
    id: ProjectId.make("browser-project"),
    title: "Browser project",
    workspaceRoot: "/workspace/browser",
    repositoryIdentity: null,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-11-14T00:00:00.000Z",
    updatedAt: "2026-11-14T00:00:00.000Z",
  },
];

// Profiles, link target and the advanced rows only work in the desktop app.
vi.mock(import("../../env"), async (original) => ({ ...(await original()), isElectron: true }));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useServer: () => current,
  readServer: () => current,
}));
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useServerScope: () => true,
  readServerScope: () => true,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: () => projects,
}));

import { BrowserSettingsPanel } from "./IntegrationsSettings";
import { SettingsScopeProvider } from "./SettingsScopeContext";
import { SettingsScopeBoundary } from "../../routes/_chat.settings";

const isInert = (element: Element) => element.closest("[inert]") !== null;

it.each([
  {
    title: "shows device preferences read-only for a project",
    search: { project: projects[0]!.id },
  },
  {
    title: "rejects an unsupported checkout before rendering device preferences",
    search: { project: projects[0]!.id, checkout: "/removed" },
  },
])("$title", async ({ search }) => {
  await ensureClientSettingsHydrated();
  await persistClientSettingsPatch(
    { browserProfiles: [{ id: "work", name: "Work", kind: "persistent" }] },
    async () => {},
  );
  const validated = validateSettingsScopeSearch(search);
  if (search.checkout !== undefined) {
    expect(validated).toEqual({ project: projects[0]!.id, unsupportedScope: true });
  }
  await using screen = await render(
    <SettingsScopeProvider search={validated} onChange={() => {}}>
      {search.checkout !== undefined ? (
        <SettingsScopeBoundary>
          <BrowserSettingsPanel />
        </SettingsScopeBoundary>
      ) : (
        <BrowserSettingsPanel />
      )}
    </SettingsScopeProvider>,
    { router: "/settings/browser" },
  );
  if (search.checkout !== undefined) {
    await expect.element(screen.getByRole("status")).toHaveTextContent("Could not open the link");
    for (const name of ["Search engine", "Open links in"]) {
      await expect.element(screen.getByRole("combobox", { name })).not.toBeInTheDocument();
    }
    await expect
      .element(screen.getByRole("switch", { name: "Agent browser access" }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: "Add profile" }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: "Work options" }))
      .not.toBeInTheDocument();
    return;
  }

  for (const name of ["Search engine", "Open links in"]) {
    expect(isInert(screen.getByRole("combobox", { name }).element())).toBe(true);
  }
  expect(isInert(screen.getByRole("switch", { name: "Agent browser access" }).element())).toBe(
    search.checkout !== undefined,
  );
  // Profiles remain editable in supported project scopes, but their default is a device preference.
  await expect.element(screen.getByRole("button", { name: "Add profile" })).toBeEnabled();
  await userEvent.click(screen.getByRole("button", { name: "Work options" }));
  await expect
    .element(page.getByRole("menuitem", { name: "Set as default" }))
    .toHaveAttribute("aria-disabled", "true");
});
