import { RegistryContext } from "@effect/atom-react";
import * as Effect from "effect/Effect";
import { Atom, AtomRegistry } from "effect/reactivity";
import {
  DEFAULT_UNIFIED_SETTINGS,
  ProjectId,
  ProviderInstanceId,
  ProviderDriverKind,
  type ServerProvider,
  type UnifiedSettings,
  ScheduledTaskId,
  ThreadId,
  type ScheduledTask,
  ServerConfig,
} from "@t3tools/contracts/single-server";
import * as Schema from "effect/Schema";
const decodeServerConfig = Schema.decodeSync(ServerConfig);
import type { Project } from "../../types";
import type { ServerPresentation } from "../../state/environments";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { createModelCapabilities } from "@t3tools/shared/model";
import { act, render } from "../../../test/render";
import { ScheduledTasksSettings } from "./ScheduledTasksSettings";
import { ConfirmDialogHost } from "../ConfirmDialogHost";

const projectId = ProjectId.make("project");
const task: ScheduledTask = {
  id: ScheduledTaskId.make("nightly"),
  title: "Review issues",
  prompt: "Review open issues",
  enabled: true,
  schedule: { type: "interval", everyMs: 60_000 },
  projectId,
  threadId: ThreadId.make("older-thread"),
  workspaceStrategy: { type: "root" },
  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
  runtimeMode: "full-access",
  interactionMode: "default",
  createdBy: "user",
  creationSource: "web",
  createdAt: "2026-09-17T00:00:00.000Z",
  updatedAt: "2026-09-17T00:00:00.000Z",
  nextRunAt: null,
  lastRunAt: null,
  lastRunStatus: "never",
  lastRunError: null,
  runCount: 0,
};

// Stands in for the thread family read the editor makes when the shell lacks the bound thread.
const threadFamilyRead = {
  snapshotSequence: 1,
  threads: [
    {
      id: task.threadId,
      title: "Fix login bug",
      modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.5" },
    },
  ],
};

const regularProject: Project = {
  id: projectId,
  title: "Project",
  workspaceRoot: "/workspace/test",
  defaultModelSelection: null,
  scripts: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const application = {
  ...regularProject,
  id: ProjectId.make("application-123"),
  title: "Application",
  workspaceRoot: "/workspace/application",
  pinnedAt: "2026-01-01T00:00:00.000Z",
};

const state = vi.hoisted(() => ({
  connected: true,
  createProject: vi.fn(),
  applicationScope: false,
  projects: [] as Project[],
  tasksLoaded: true,
  remove: vi.fn(),
  tasks: [] as ScheduledTask[],
  providers: null as unknown as Atom.Writable<ReadonlyArray<ServerProvider>>,
  settings: null as unknown as UnifiedSettings,
  upsert: vi.fn(),
}));
const permissions = new Map<string, Atom.Writable<boolean>>();

function setup() {
  state.connected = true;
  state.applicationScope = false;
  state.projects = [application, regularProject];
  state.createProject.mockReset();
  state.tasksLoaded = true;
  state.remove.mockReset().mockReturnValue(Effect.succeed({ id: task.id }));
  state.tasks = [task];
  state.providers = Atom.make<ReadonlyArray<ServerProvider>>([]);
  state.settings = DEFAULT_UNIFIED_SETTINGS;
  state.upsert.mockReset().mockReturnValue(Effect.succeed({ id: task.id }));
  permissions.clear();
  permissions.set("", Atom.make(true));
}

vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  readServerScope: () => state.connected,
}));

function environment(): ServerPresentation {
  const config = decodeServerConfig({
    environment: {
      label: "Laptop",
      platform: { os: "linux", arch: "x64" },
      serverVersion: "1.0.0",
      capabilities: { oneTimeSchedules: true, scheduledTaskThreadModes: true },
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
  return {
    label: "Laptop",
    displayUrl: window.location.origin,
    connection: {
      desired: true,
      network: "online",
      stage: null,
      attempt: 0,
      generation: 1,
      lastFailure: null,
      retryAt: null,
      phase: state.connected ? "connected" : "offline",
    },
    serverConfig: state.connected ? { ...config, settings: state.settings } : null,
    environment: config.environment,
  };
}

vi.mock(import("./SettingsScopeContext"), async (original) => {
  const scope = () => {
    const entry = environment();
    return {
      scope: state.applicationScope
        ? {
            kind: "project" as const,
            label: application.title,
            project: { ...application, displayName: application.title, projectKey: application.id },
          }
        : { kind: "server" as const, label: "Defaults" },
      groups: [],
      search: {},
      server: entry,
      connected: state.connected,
      target: null,
      deviceOnly: false,
      selectScope: vi.fn(),
    };
  };
  return {
    ...(await original()),
    useSettingsScope: scope,
  };
});
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();

  return {
    ...actual,
    server: {
      ...actual.server,
      deleteScheduledTask: {
        ...actual.server.deleteScheduledTask,
        run: state.remove,
      },
      providersValueAtom: Atom.make((get) => get(state.providers)),
      upsertScheduledTask: {
        ...actual.server.upsertScheduledTask,
        run: state.upsert,
        permissionAtom: () => permissions.get("")!,
      },
    },
  };
});
vi.mock(import("../../state/threads"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    threadFamilies: { ...actual.threadFamilies, familyAtom: (() => threadFamilyRead) as never },
  };
});
// Mirrors the real query: a null request (disconnected environment) has no data.
vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useServerQuery: ((request: unknown) => ({
    data:
      request === null || request === threadFamilyRead
        ? request
        : { timeZone: "Europe/Berlin", tasks: state.tasksLoaded ? state.tasks : [] },
    error: null,
    isPending: false,
    refresh: vi.fn(),
  })) as never,
}));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useServer: environment,
}));
vi.mock(import("../../state/projects"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    projectCommands: {
      ...actual.projectCommands,
      create: { ...actual.projectCommands.create, run: state.createProject },
    },
  };
});
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: () => state.projects,
}));
vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  usePrimarySettings: (() => state.settings) as never,
}));

function setupEffortTask() {
  setup();
  const selection = {
    ...task.modelSelection,
    options: [{ id: "reasoningEffort", value: "high" }],
  };
  state.tasks = [{ ...task, threadId: null, modelSelection: selection }];
  state.settings = { ...DEFAULT_UNIFIED_SETTINGS, defaultModelSelection: selection };
  state.providers = Atom.make<ReadonlyArray<ServerProvider>>([
    {
      instanceId: selection.instanceId,
      driver: ProviderDriverKind.make("codex"),
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-11-03T00:00:00.000Z",
      models: [
        {
          slug: selection.model,
          name: "GPT-5.4",
          isCustom: false,
          capabilities: createModelCapabilities({
            optionDescriptors: [
              {
                id: "reasoningEffort",
                label: "Reasoning effort",
                type: "select",
                options: [
                  { id: "low", label: "Low", isDefault: true },
                  { id: "high", label: "High" },
                ],
                currentValue: "low",
              },
            ],
          }),
        },
        { slug: "plain", name: "Plain model", isCustom: false, capabilities: null },
        { slug: "gpt-5.5", name: "Bound model", isCustom: false, capabilities: null },
      ],
      skills: [],
      slashCommands: [],
    },
  ]);
  return selection;
}

async function fillTitleAndPrompt() {
  await userEvent.fill(page.getByRole("textbox", { name: "Name" }), "Effort task");
  await userEvent.fill(page.getByRole("textbox", { name: "Prompt", exact: true }), "Review issues");
}

// Each scenario reads its own provider snapshot, including the empty one.
function renderSearch(taskId?: ScheduledTaskId) {
  const registry = AtomRegistry.make();
  return {
    view: (
      <RegistryContext.Provider value={registry}>
        <ScheduledTasksSettings taskId={taskId} />
      </RegistryContext.Provider>
    ),
    [Symbol.dispose]: () => registry.dispose(),
  };
}

describe("ScheduledTasksSettings", () => {
  it("keeps the job search action out of the application scope", async () => {
    setupEffortTask();
    state.applicationScope = true;
    using search = renderSearch();
    await using screen = await render(search.view);
    await expect.element(screen.getByRole("button", { name: "New task" })).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Job search" }))
      .not.toBeInTheDocument();
  });

  it("adds a separate search project without losing the draft or starting a run", async () => {
    setupEffortTask();
    state.projects = [application];
    state.createProject
      .mockReturnValueOnce(
        Effect.fail({ _tag: "ProjectCreationFailed", message: "Cannot create folder" }),
      )
      .mockImplementationOnce(
        (_, input: { projectId: ProjectId; title: string; workspaceRoot: string }) => {
          state.projects = [
            application,
            {
              ...regularProject,
              id: input.projectId,
              title: input.title,
              workspaceRoot: input.workspaceRoot,
            },
          ];
          return Effect.succeed({});
        },
      );
    using search = renderSearch();
    await using screen = await render(search.view);
    await screen.getByRole("button", { name: "Job search" }).click();
    const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
    const query = "Junior Python, Hamburg, public employer pages";
    await userEvent.fill(prompt, query);
    const createTask = page.getByRole("button", { name: "Create task" });
    await expect.element(createTask).toBeDisabled();
    expect(state.createProject).not.toHaveBeenCalled();
    const add = page.getByRole("button", { name: "Create search project" });
    await add.click();
    await expect.element(prompt).toHaveValue(query);
    await expect.element(createTask).toBeDisabled();
    await add.click();
    await expect.element(prompt).toHaveValue(query);
    expect(state.upsert).not.toHaveBeenCalled();
    await expect.element(createTask).toBeEnabled();
    expect(state.createProject).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        workspaceRoot: expect.stringMatching(/^\/workspace\/test\/job-search-/),
        title: "Job search",
        createWorkspaceRootIfMissing: true,
      }),
    );
    const newId = state.projects[1]!.id;
    expect(newId).not.toBe("application-123");
    await createTask.click();
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        expect.objectContaining({ projectId: newId, enabled: false, threadMode: "continue" }),
      ),
    );
  });

  it("shows a job search handoff without claiming the research succeeded", async () => {
    setup();
    state.tasks = [
      {
        ...task,
        title: "Hamburg",
        prompt: "# Paperkite Job Search\nPython in Hamburg",
        threadMode: "continue",
        lastRunStatus: "succeeded",
      },
    ];
    using search = renderSearch();
    await using screen = await render(search.view);
    await expect.element(screen.getByText("Python in Hamburg", { exact: true })).toBeVisible();
    await expect.element(screen.getByText("Sent to chat")).toBeVisible();
    await expect
      .element(screen.getByRole("link"))
      .toHaveAttribute("href", expect.stringContaining("older-thread"));
  });

  it("creates a paused job search in its own continuing thread only after configuration", async () => {
    setupEffortTask();
    using search = renderSearch();
    await using screen = await render(search.view);
    await screen.getByRole("button", { name: "Job search" }).click();
    const create = page.getByRole("button", { name: "Create task" });
    await expect.element(create).toBeDisabled();
    const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
    const text = (prompt.element() as HTMLTextAreaElement).value;
    expect(text).toContain("Never apply");
    expect(text).toContain("source status");
    expect(text).toContain("previous runs");
    await userEvent.fill(
      prompt,
      text
        .replace("[profile]", "Junior Python")
        .replace("[region]", "Hamburg")
        .replace("[sources]", "public employer pages"),
    );
    expect(state.upsert).not.toHaveBeenCalled();
    await create.click();
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        expect.objectContaining({
          projectId,
          enabled: false,
          threadId: null,
          threadMode: "continue",
          runtimeMode: "approval-required",
          prompt: expect.stringContaining("Junior Python"),
          schedule: expect.objectContaining({ timeOfDay: "09:00", weekdays: [1, 2, 3, 4, 5] }),
        }),
      ),
    );
  });

  it("keeps a linked search separate from application projects and bound to its results", async () => {
    setupEffortTask();
    state.tasks = [
      {
        ...task,
        title: "Hamburg",
        prompt: "# Paperkite Job Search\nPython in Hamburg",
        threadMode: "continue",
        schedule: { type: "fixed_time", timeOfDay: "09:00", weekdays: [1] },
        runtimeMode: "approval-required",
      },
    ];
    using search = renderSearch(task.id);
    await using screen = await render(search.view);
    const dialog = screen.getByRole("dialog");
    await expect
      .element(dialog.getByRole("textbox", { name: "Prompt", exact: true }))
      .toHaveValue("Python in Hamburg");
    await expect
      .element(dialog.getByRole("link"))
      .toHaveAttribute("href", expect.stringContaining("older-thread"));
    await expect.element(dialog.getByRole("combobox", { name: "Project" })).toBeDisabled();
  });

  it("shows a missing provider before creating a job search", async () => {
    setup();
    using search = renderSearch();
    await using screen = await render(search.view);
    await screen.getByRole("button", { name: "Job search" }).click();
    await userEvent.fill(
      page.getByRole("textbox", { name: "Prompt", exact: true }),
      "Junior Python, Hamburg, public employer pages",
    );
    await expect.element(page.getByRole("button", { name: "Create task" })).toBeDisabled();
    await expect
      .element(page.getByRole("dialog").getByText("No providers available"))
      .toBeVisible();
    expect(state.upsert).not.toHaveBeenCalled();
  });

  it("only deletes a scheduled task after confirmation, including after cancelling", async () => {
    setup();
    await using screen = await render(
      <>
        <ScheduledTasksSettings />
        <ConfirmDialogHost />
      </>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Actions for Review issues" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Delete", exact: true }));
    await expect.element(page.getByRole("alertdialog")).toBeVisible();
    expect(state.remove).not.toHaveBeenCalled();
    await userEvent.click(page.getByRole("button", { name: "Cancel", exact: true }));
    expect(state.remove).not.toHaveBeenCalled();
    await expect
      .element(screen.getByRole("button", { name: "Actions for Review issues" }))
      .toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Actions for Review issues" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Delete", exact: true }));
    await userEvent.click(page.getByRole("button", { name: "Confirm", exact: true }));
    await vi.waitFor(() =>
      expect(state.remove).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
        id: task.id,
      }),
    );
  });

  it.each([false, true])(
    "keeps model options when the same model is reselected (existing task: %s)",
    async (editing) => {
      const selection = setupEffortTask();
      await using screen = await render(
        <ScheduledTasksSettings {...(editing ? { taskId: task.id } : {})} />,
      );
      if (!editing) {
        await screen.getByRole("button", { name: "New task" }).click();
      }
      await fillTitleAndPrompt();
      await page.getByRole("button", { name: "GPT-5.4", exact: true }).click();
      await page.getByRole("option", { name: /GPT-5.4/ }).click();
      await expect.element(page.getByRole("button", { name: "High", exact: true })).toBeVisible();
      await page.getByRole("button", { name: editing ? "Save task" : "Create task" }).click();
      await vi.waitFor(() =>
        expect(state.upsert).toHaveBeenLastCalledWith(
          expect.anything(),
          expect.objectContaining({ modelSelection: selection }),
        ),
      );
    },
  );

  it("saves a changed effort and drops options when switching models", async () => {
    const selection = setupEffortTask();
    await using screen = await render(<ScheduledTasksSettings taskId={task.id} />);
    await fillTitleAndPrompt();
    await page.getByRole("button", { name: "High", exact: true }).click();
    await page.getByRole("menuitemradio", { name: /^Low/ }).click();
    await expect.element(page.getByRole("button", { name: "Low", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Save task" }).click();
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({
          modelSelection: {
            ...selection,
            options: expect.arrayContaining([{ id: "reasoningEffort", value: "low" }]),
          },
        }),
      ),
    );

    await screen.rerender(<ScheduledTasksSettings />);
    await screen.rerender(<ScheduledTasksSettings taskId={task.id} />);
    await page.getByRole("button", { name: "GPT-5.4", exact: true }).click();
    await page.getByRole("option", { name: /Plain model/ }).click();
    expect(page.getByRole("button", { name: "High", exact: true }).query()).toBeNull();
    await page.getByRole("button", { name: "Save task" }).click();
    await vi.waitFor(() =>
      expect(state.upsert).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({
          modelSelection: { instanceId: selection.instanceId, model: "plain" },
        }),
      ),
    );
  });
  it("reacts to current-server operation eligibility", async () => {
    setup();
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <ScheduledTasksSettings />
      </RegistryContext.Provider>,
    );
    const create = screen.getByRole("button", { name: "New task" });
    await expect.element(create).toBeEnabled();
    await act(() => registry.set(permissions.get("")!, false));
    await expect.element(create).toBeDisabled();
    await act(() => registry.set(permissions.get("")!, true));
    await expect.element(create).toBeEnabled();
  });

  it("disables creation without a connected target", async () => {
    setup();
    state.connected = false;
    permissions.set("", Atom.make(false));
    await using screen = await render(<ScheduledTasksSettings />);
    await expect.element(screen.getByRole("button", { name: "New task" })).toBeDisabled();
  });

  it("keeps a linked task's unsaved edits across a disconnect and reconnect", async () => {
    setup();
    await using screen = await render(<ScheduledTasksSettings taskId={task.id} />);
    await expect.element(page.getByRole("dialog").getByText("Fix login bug")).toBeVisible();
    const name = page.getByRole("dialog").getByRole("textbox", { name: "Name" });
    await expect.element(name).toHaveValue("Review issues");
    await userEvent.fill(name, "Review stale issues");

    state.connected = false;
    await screen.rerender(<ScheduledTasksSettings taskId={task.id} />);

    await expect.element(name).toHaveValue("Review stale issues");

    state.connected = true;
    await screen.rerender(<ScheduledTasksSettings taskId={task.id} />);
    await expect.element(name).toHaveValue("Review stale issues");
  });

  it("offers no model choice for a task bound to a thread, whose runs use the thread's model", async () => {
    setupEffortTask();
    state.tasks = [{ ...state.tasks[0]!, threadId: task.threadId }];
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    await using _screen = await render(
      <RegistryContext.Provider value={registry}>
        <ScheduledTasksSettings taskId={task.id} />
      </RegistryContext.Provider>,
    );
    await expect.element(page.getByRole("dialog").getByText("Fix login bug")).toBeVisible();
    const enabledPicker = document.querySelector(
      '[role="dialog"] [data-chat-provider-model-picker]:not(:disabled)',
    );
    expect(enabledPicker).toBeNull();
    expect(page.getByRole("button", { name: "High", exact: true }).query()).toBeNull();
    await expect
      .element(page.getByRole("dialog").getByRole("button", { name: "Bound model", exact: true }))
      .toBeDisabled();
  });

  it("keeps an editor the user opened when the linked task loads later", async () => {
    setup();
    state.tasksLoaded = false;
    await using screen = await render(<ScheduledTasksSettings taskId={task.id} />);
    await userEvent.click(page.getByRole("button", { name: "New task" }));
    const dialog = page.getByRole("dialog");
    const name = dialog.getByRole("textbox", { name: "Name" });
    await userEvent.fill(name, "My draft");

    state.tasksLoaded = true;
    await screen.rerender(<ScheduledTasksSettings taskId={task.id} />);

    await expect.element(dialog.getByRole("heading", { name: "New task" })).toBeInTheDocument();
    await expect.element(name).toHaveValue("My draft");
  });

  it("keeps a new task's draft when the user clicks outside the editor", async () => {
    setup();
    await using _screen = await render(<ScheduledTasksSettings />);
    await userEvent.click(page.getByRole("button", { name: "New task" }));
    const dialog = page.getByRole("dialog");
    const name = dialog.getByRole("textbox", { name: "Name" });
    await userEvent.fill(name, "My draft");

    await userEvent.click(document.body, { position: { x: 1, y: 1 } });

    await expect.element(dialog).toHaveAttribute("data-open");
    await expect.element(name).toHaveValue("My draft");
  });
});
