import type { AnalysisSettings, DocumentRequest } from "@paperkite/contracts/documents";
import type { Application, ApplicationSave } from "@t3tools/contracts/single-server/applications";
import { WS_METHODS } from "@t3tools/contracts/single-server";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { createMemoryHistory } from "@tanstack/react-router";
import * as Stream from "effect/Stream";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { answerRpc, dispatchedCommands, installFakeServer } from "../../test/fakeServer";
import { renderWithNetwork } from "../../test/w02NetworkRender";
import { AppRoot } from "../AppRoot";
import { __setClientSettingsForTests, getClientSettings } from "../hooks/useSettings";
import { getRouter } from "../router";
import stylesheet from "../index.css?inline";

vi.mock(import("../lib/runtime"), async (original) => {
  const actual = await original();
  const Layer = await import("effect/Layer");
  const { FetchHttpClient } = await import("effect/http");
  return {
    ...actual,
    layer: Layer.merge(
      actual.layer,
      Layer.succeed(FetchHttpClient.Fetch, (input, init) => globalThis.fetch(input, init)),
    ),
  };
});
vi.mock(import("@t3tools/client-runtime/single-server/session"), async (original) => {
  const [actual, { fakeSessionFactory }, Layer] = await Promise.all([
    original(),
    import("../../test/fakeServer"),
    import("effect/Layer"),
  ]);
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

const button = (name: string) => page.getByRole("button", { name, exact: true });
const welcome = page.getByRole("heading", { name: "Welcome to Paperkite" });
const empty = {
  state: "fresh",
  profile: false,
  signature: false,
  cv: false,
  cover: false,
  pendingImport: false,
  preparing: false,
};

async function visit(
  options: {
    setup?: (request: Request) => Promise<Response>;
    cover?: AnalysisSettings;
    path?: string;
    oldBrowser?: boolean;
    mobile?: boolean;
  } = {},
) {
  await using stack = new AsyncDisposableStack();
  await page.viewport(options.mobile ? 360 : 1280, options.mobile ? 690 : 890);
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  stack.defer(() => style.remove());
  const previous = getClientSettings();
  stack.defer(() => __setClientSettingsForTests(previous));
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: options.oldBrowser ? "2026-01-01T00:00:00.000Z" : null,
  });
  const applications: Application[] = [];
  const requests: string[] = [];
  const documents: DocumentRequest[] = [];
  const server = stack.use(
    installFakeServer([], {
      providers: [],
      applications,
      emptyWorkspace: true,
      setupRequest: async (request) => {
        requests.push(request.method);
        if (options.setup) return options.setup(request);
        return Response.json({ ...empty, state: applications.length ? "existing" : "fresh" });
      },
      documentRequest: async (request) => {
        const command: DocumentRequest = await request.json();
        documents.push(command);
        if (command.action === "imports")
          return Response.json({ type: "imports", items: [], templates: [] });
        if (command.action === "analysisSettings")
          return Response.json({
            type: "settings",
            settings: options.cover ?? { enabled: false, revision: 0, selection: null },
          });
        if (command.action === "saveAnalysisSettings" && options.cover)
          return Response.json({
            type: "settings",
            settings: { ...command.settings, revision: options.cover.revision + 1 },
          });
        throw new Error("Unexpected document action: " + command.action);
      },
      applicationRequest: async (request) => {
        if (request.method === "GET") return Response.json({ postings: [], letters: [] });
        const { templates, analysisVersion, ...fields }: ApplicationSave = await request.json();
        expect(templates).toEqual({ cv: null, cover: null });
        expect(analysisVersion).toBeUndefined();
        const saved = { ...fields, revision: 1, workspaceRoot: "/workspace/example" };
        applications.push(saved);
        return Response.json(saved);
      },
    }),
  );
  stack.use(
    answerRpc(WS_METHODS.subscribeServerLifecycle, () =>
      Stream.make({
        type: "welcome" as const,
        version: 1 as const,
        sequence: 1,
        payload: {
          environment: server.config.environment,
          cwd: server.config.cwd,
          projectName: "Test",
          bootstrapStatus: "complete" as const,
        },
      }).pipe(Stream.concat(Stream.never)),
    ),
  );
  const router = getRouter(createMemoryHistory({ initialEntries: [options.path ?? "/"] }));
  await router.load();
  // AppRoot owns navigation between the home page, setup and the application dialog.
  stack.use(await renderWithNetwork(<AppRoot router={router} />, { router: false }));
  const cleanup = stack.move();
  return {
    router,
    applications,
    requests,
    documents,
    [Symbol.asyncDispose]: () => cleanup.disposeAsync(),
  };
}

it.each([false, true])(
  "offers a manual first application on an empty installation without providers (old browser: %s)",
  async (oldBrowser) => {
    await using view = await visit({ oldBrowser, mobile: oldBrowser });
    const create = button("Create first application");
    await expect.element(create).toBeVisible();
    expect(view.router.state.location.pathname).toBe("/welcome");
    await expect
      .element(page.getByRole("switch", { name: "Draft cover letters for new applications" }))
      .toBeDisabled();
    await expect
      .element(page.getByText("You can create applications without an AI provider."))
      .toBeVisible();
    expect(view.documents).toEqual([{ action: "analysisSettings", purpose: "cover" }]);
    expect(view.requests).not.toContain("POST");
    expect(dispatchedCommands()).toEqual([]);
    const dialog = page.getByRole("dialog", { name: "New application" });
    await create.click();
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByLabelText("Company")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(create).toHaveFocus();
    expect(view.applications).toEqual([]);
    await create.click();
    await dialog.getByLabelText("Company").fill("Studio Anker");
    await dialog.getByLabelText("Position").fill("UX Design");
    await dialog.getByRole("button", { name: "Continue", exact: true }).click();
    await dialog.getByRole("button", { name: "Create application", exact: true }).click();
    await expect.element(dialog).not.toBeInTheDocument();
    await expect
      .element(page.getByLabelText("Application navigation").getByText("Studio Anker"))
      .toBeVisible();
    expect(view.router.state.location.pathname).toBe("/");
    expect(view.applications).toMatchObject([
      { company: "Studio Anker", position: "UX Design", revision: 1 },
    ]);
    expect(view.applications).toHaveLength(1);
    expect(dispatchedCommands()).toEqual([]);
  },
);

it("can turn off the saved cover letter preference without a provider and keeps its instructions", async () => {
  const cover = {
    enabled: true,
    revision: 7,
    selection: { instanceId: "offline", model: "test-model" },
    instructions: "Use short sentences.",
  };
  await using view = await visit({
    cover,
    setup: async () => Response.json({ ...empty, state: "started" }),
  });
  const toggle = page.getByRole("switch", { name: "Draft cover letters for new applications" });
  await expect.element(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect.element(toggle).toHaveAttribute("aria-checked", "false");
  await expect.element(toggle).toBeDisabled();
  expect(view.documents).toEqual([
    { action: "analysisSettings", purpose: "cover" },
    { action: "saveAnalysisSettings", purpose: "cover", settings: { ...cover, enabled: false } },
  ]);
  expect(view.requests).not.toContain("POST");
  expect(dispatchedCommands()).toEqual([]);
});

it.each(["skipped", "completed", "existing"])(
  "opens the workspace for a fresh browser when setup is %s",
  async (state) => {
    await using view = await visit({ setup: async () => Response.json({ ...empty, state }) });
    await expect.element(button("New application")).toBeVisible();
    expect(view.router.state.location.pathname).toBe("/");
    expect(view.requests).toEqual(["GET"]);
    await expect.element(welcome).not.toBeInTheDocument();
    expect(dispatchedCommands()).toEqual([]);
  },
);

it("keeps a failed skip retryable and never hides setup just in this browser", async () => {
  let state = "fresh";
  let attempts = 0;
  await using view = await visit({
    setup: async (request) => {
      if (request.method === "POST") {
        expect(await request.json()).toEqual({ decision: "skipped" });
        if (!attempts++) return new Response(null, { status: 503 });
        state = "skipped";
      }
      return Response.json({ ...empty, state });
    },
  });
  await button("Skip setup").click();
  await expect.element(page.getByRole("alert")).toBeVisible();
  await expect.element(welcome).toBeVisible();
  await button("Skip setup").click();
  await expect.element(button("New application")).toBeVisible();
  expect(view.router.state.location.pathname).toBe("/");
  expect(attempts).toBe(2);
  expect(getClientSettings().onboardingCompletedAt).toBeNull();
  expect(dispatchedCommands()).toEqual([]);
});

it("resumes real progress and only records completion on explicit confirmation", async () => {
  const decisions: unknown[] = [];
  await using view = await visit({
    setup: async (request) => {
      if (request.method === "POST") decisions.push(await request.json());
      return Response.json({
        ...empty,
        state: decisions.length ? "completed" : "started",
        profile: true,
        pendingImport: true,
      });
    },
  });
  await expect.element(page.getByText("Profile details saved.")).toBeVisible();
  await expect.element(page.getByText("Resume an unfinished import.")).toBeVisible();
  await expect
    .element(page.getByRole("link", { name: "Open profile" }))
    .toHaveAttribute("href", "/settings/profile#profile-personal");
  await expect
    .element(page.getByRole("link", { name: "Add signature" }))
    .toHaveAttribute("href", "/settings/profile#profile-signature");
  await expect
    .element(page.getByRole("link", { name: "Manage templates" }))
    .toHaveAttribute("href", "/settings/document-templates");
  await expect
    .element(page.getByRole("link", { name: "Set up agents" }))
    .toHaveAttribute("href", "/welcome#agents");
  expect(decisions).toEqual([]);
  await button("Finish setup").click();
  await expect.element(button("New application")).toBeVisible();
  expect(decisions).toEqual([{ decision: "completed" }]);
  expect(view.applications).toEqual([]);
  expect(dispatchedCommands()).toEqual([]);
});

it("keeps a pending job accessible from the workspace without claiming setup is complete", async () => {
  await using view = await visit({
    setup: async () => Response.json({ ...empty, state: "started", preparing: true }),
  });
  await expect.element(button("New application")).toBeVisible();
  expect(view.requests).toEqual(["GET"]);
  expect(dispatchedCommands()).toEqual([]);
});

it("keeps work accessible if the server status fails and lets the user retry from settings", async () => {
  let unavailable = true;
  await using view = await visit({
    setup: async () => (unavailable ? new Response(null, { status: 503 }) : Response.json(empty)),
  });
  await expect.element(button("New application")).toBeVisible();
  await view.router.navigate({ to: "/welcome" });
  await expect.element(page.getByText("Could not load setup.")).toBeVisible();
  unavailable = false;
  await button("Retry").click();
  await expect.element(button("Create first application")).toBeVisible();
  expect(view.requests).not.toContain("POST");
  expect(dispatchedCommands()).toEqual([]);
});

it("does not trap a user leaving an unavailable guide in another startup check", async () => {
  let unavailable = true;
  await using view = await visit({
    path: "/welcome",
    setup: async () => (unavailable ? new Response(null, { status: 503 }) : Response.json(empty)),
  });
  await expect.element(page.getByText("Could not load setup.")).toBeVisible();
  unavailable = false;
  await button("Go to applications").click();
  await expect.element(button("New application")).toBeVisible();
  expect(view.requests).toEqual(["GET"]);
  expect(view.router.state.location.pathname).toBe("/");
  expect(dispatchedCommands()).toEqual([]);
});

it("reopens the guide intentionally while preserving the previous decision", async () => {
  await using view = await visit({
    path: "/welcome",
    setup: async () => Response.json({ ...empty, state: "existing", signature: true }),
  });
  await expect.element(welcome).toBeVisible();
  await expect.element(page.getByText("Signature saved")).toBeVisible();
  await button("Go to applications").click();
  await expect.element(button("New application")).toBeVisible();
  expect(view.requests).not.toContain("POST");
  expect(dispatchedCommands()).toEqual([]);
});
