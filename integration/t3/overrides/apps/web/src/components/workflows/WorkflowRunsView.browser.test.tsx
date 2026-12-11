import { AsyncResult, Atom } from "effect/reactivity";
import * as Effect from "effect/Effect";
import * as Cause from "effect/Cause";
import {
  ThreadId,
  type WorkflowRun,
  type WorkflowRunReference,
} from "@t3tools/contracts/single-server";
import {
  WorkflowRequestError,
  type WorkflowRunDetail,
  type WorkflowQuestion,
  type WorkflowRunsSnapshot,
  type WorkflowStep,
} from "@t3tools/contracts/single-server";
import { describe, expect, it, vi } from "vite-plus/test";
import { page as browserPage, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { renderWithNetwork as render } from "../../../test/w02NetworkRender";
import type { WorkflowPaneTab } from "./workflowPane.logic";
import { WorkflowRunsView } from "./WorkflowRunsView";

vi.mock("../../../../../packages/client-runtime/src/single-server/session.ts", async (original) => {
  const actual = await original<typeof import("@t3tools/client-runtime/single-server/session")>();
  const { fakeSessionFactory } = await import("../../../test/fakeServer");
  const Layer = await import("effect/Layer");
  return { ...actual, layer: Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory) };
});

const at = (minute: number) => new Date(Date.UTC(2026, 10, 1, 0, minute)).toISOString();
const run = (fields: Partial<WorkflowRun> & Pick<WorkflowRun, "runId" | "title">): WorkflowRun => ({
  workflow: "release",
  version: 1,
  status: "running",
  detail: null,
  result: null,
  pauses: 0,
  retired: false,
  resumesAt: null,
  parentRunId: null,
  parentStep: null,
  startedAt: at(0),
  updatedAt: at(5),
  endedAt: null,
  ...fields,
});
const step = (
  fields: Partial<WorkflowStep> & Pick<WorkflowStep, "name" | "kind">,
): WorkflowStep => ({
  status: "completed",
  attempts: 1,
  detail: null,
  threadId: null,
  result: null,
  said: null,
  startedAt: at(0),
  endedAt: at(0),
  ...fields,
});

const state = vi.hoisted(() => ({
  snapshot: { workflows: [], runs: [], questions: [] } as WorkflowRunsSnapshot,
  steps: {} as Record<string, ReadonlyArray<WorkflowStep>>,
  references: {} as Record<string, ReadonlyArray<WorkflowRunReference>>,
  commands: [] as Array<readonly [label: string | undefined, input: unknown]>,
  permitted: true,
  detailError: null as string | null,
}));
const canOperate = Atom.make(true);
const cannotOperate = Atom.make(false);

function setup(
  given: Omit<WorkflowRunsSnapshot, "workflows"> & Partial<Pick<WorkflowRunsSnapshot, "workflows">>,
  steps: Record<string, ReadonlyArray<WorkflowStep>> = {},
  references: Record<string, ReadonlyArray<WorkflowRunReference>> = {},
) {
  state.snapshot = { workflows: [], ...given };
  state.steps = steps;
  state.references = references;
  state.commands = [];
  state.permitted = true;
  state.detailError = null;
}

vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  const permissionAtom = () => (state.permitted ? canOperate : cannotOperate);
  const record = (label: string, value: unknown) =>
    Effect.sync(() => {
      state.commands.push([label, value]);
    });
  return {
    ...actual,
    server: {
      ...actual.server,
      workflowsLive: () => Atom.make(AsyncResult.success(state.snapshot)),
      workflowRun: ({ runId }: { readonly runId: string }) =>
        Atom.make(
          state.detailError !== null
            ? AsyncResult.failure<WorkflowRunDetail, WorkflowRequestError>(
                Cause.fail(new WorkflowRequestError({ message: state.detailError })),
              )
            : AsyncResult.success({
                run: state.snapshot.runs.find((run) => run.runId === runId)!,
                steps: state.steps[runId] ?? [],
                references: state.references[runId] ?? [],
              }),
        ),
      answerWorkflowQuestion: {
        ...actual.server.answerWorkflowQuestion,
        permissionAtom,
        run: (_registry, input) => record("workflow answer", input),
      },
      resumeWorkflowRun: {
        ...actual.server.resumeWorkflowRun,
        permissionAtom,
        run: (_registry, input) => record("workflow resume", input),
      },
      cancelWorkflowRun: {
        ...actual.server.cancelWorkflowRun,
        permissionAtom,
        run: (_registry, input) => record("workflow cancel", input),
      },
    },
  };
});
// The chat's renderer loads its highlighter; a question's body only has to reach the page.
vi.mock("../ChatMarkdown", () => ({
  default: ({ text }: { readonly text: string }) => <div>{text}</div>,
}));

const question: WorkflowQuestion = {
  runId: "ship",
  name: "approve",
  request: {
    title: "Ship release 1.2?",
    choices: ["Ship", "Hold"],
    data: { body: "The diff touches the installer." },
  },
  askedAt: at(4),
  thread: { threadId: ThreadId.make("thread-9") },
};

const documentReference: WorkflowRunReference = {
  kind: "document",
  key: "design-note",
  address: { path: "design.md" },
  title: "Design note",
  url: "https://example.test/design",
  state: "draft",
  steps: ["triage"],
  origin: "step",
};

/** Wide enough for the list and the run side by side; put back when the test ends. */
async function desktop() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  await browserPage.viewport(1280, 800);
  return { [Symbol.asyncDispose]: () => browserPage.viewport(width, height) };
}

const page = (
  selectedRunId: string | null = null,
  on: {
    readonly select?: (runId: string | null) => void;
    readonly thread?: () => void;
    readonly reference?: () => void;
  } = {},
  shownTab: WorkflowPaneTab | null = null,
) => (
  <WorkflowRunsView
    selectedRunId={selectedRunId}
    paneOpen={shownTab !== null}
    shownTab={shownTab}
    onSelect={on.select ?? vi.fn()}
    onOpenThread={on.thread ?? vi.fn()}
    onOpenReference={on.reference ?? vi.fn()}
    onOpenDefinitions={vi.fn()}
  />
);

describe("WorkflowRunsView", () => {
  it("opens on the question that waits, and answers it with the reason given", async () => {
    setup(
      {
        runs: [
          run({ runId: "busy", title: "Nightly sync" }),
          run({ runId: "ship", title: "Release 1.2", status: "waiting", detail: "approve" }),
        ],
        questions: [question],
      },
      { ship: [step({ name: "approve", kind: "ask", status: "running", endedAt: null })] },
    );
    const thread = vi.fn();
    await using _desktop = await desktop();
    await using screen = await render(page(null, { thread }));

    // The list opens on what waits on a person, and the run that asks is the one shown.
    const runs = screen.getByRole("navigation", { name: "Workflow runs" });
    await expect.element(runs.getByRole("button", { name: /Release 1\.2/ })).toBeVisible();
    await expect
      .element(runs.getByRole("button", { name: /Nightly sync/ }))
      .not.toBeInTheDocument();
    await expect.element(runs).toMatchTextContent("Asks: Ship release 1.2?");
    await expect.element(screen.getByText("The diff touches the installer.")).toBeVisible();

    await screen.getByRole("button", { name: "Ask the agent first" }).click();
    expect(thread).toHaveBeenCalledWith("ship", { threadId: "thread-9" });

    await screen.getByRole("button", { name: "Add a reason" }).click();
    await userEvent.fill(
      screen.getByRole("textbox", { name: "Reason for Ship release 1.2?" }),
      "  Too risky today ",
    );
    await screen.getByRole("button", { name: "Hold", exact: true }).click();

    await vi.waitFor(() =>
      expect(state.commands).toEqual([
        [
          "workflow answer",
          { runId: "ship", name: "approve", choice: "Hold", reason: "Too risky today" },
        ],
      ]),
    );
  });

  it("answers a question whose steps did not load, and says a linked run is not here", async () => {
    setup({
      runs: [run({ runId: "ship", title: "Release 1.2", status: "waiting", detail: "approve" })],
      questions: [question],
    });
    state.detailError = "The server did not answer.";
    await using _desktop = await desktop();
    {
      await using screen = await render(page("ship"));
      await expect.element(screen.getByText("The server did not answer.")).toBeVisible();
      await screen.getByRole("button", { name: "Ship", exact: true }).click();
      await vi.waitFor(() =>
        expect(state.commands).toEqual([
          ["workflow answer", { runId: "ship", name: "approve", choice: "Ship" }],
        ]),
      );
    }

    // A link to a run this environment does not have never shows another run in its place.
    const select = vi.fn();
    await using screen = await render(page("gone", { select }));
    await expect.element(screen.getByText("This run is not here")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Ship", exact: true }))
      .not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Back to the runs" }).click();
    expect(select).toHaveBeenCalledWith(null);
  });

  it("says a linked run is not here where nothing has run yet", async () => {
    setup({ runs: [], questions: [] });
    const select = vi.fn();
    await using screen = await render(page("gone", { select }));
    await expect.element(screen.getByText("This run is not here")).toBeVisible();
    await screen.getByRole("button", { name: "Back to the runs" }).click();
    expect(select).toHaveBeenCalledWith(null);
  });

  it("turns answers off when the current server command is unavailable", async () => {
    setup({
      runs: [run({ runId: "ship", title: "Release 1.2", status: "waiting" })],
      questions: [question],
    });
    state.permitted = false;
    await using _desktop = await desktop();
    await using screen = await render(page());

    await expect.element(screen.getByRole("button", { name: "Ship", exact: true })).toBeDisabled();
    await expect.element(screen.getByRole("button", { name: "Hold", exact: true })).toBeDisabled();
  });

  it("says why a run paused at the step that failed, and resumes it", async () => {
    setup(
      {
        runs: [
          run({
            runId: "sync",
            title: "Sync labels",
            status: "paused",
            detail: "apply: 503",
            pauses: 1,
          }),
        ],
        questions: [],
      },
      {
        sync: [
          // A failure the workflow caught and went on from is not where it paused.
          step({ name: "lint", kind: "step", status: "failed", endedAt: at(1), detail: "lint" }),
          step({ name: "fetch", kind: "step", startedAt: at(1), endedAt: at(1) }),
          step({
            name: "apply",
            kind: "agent",
            status: "failed",
            attempts: 3,
            detail: "503",
            threadId: "thread-apply",
            startedAt: at(2),
            endedAt: at(3),
          }),
        ],
      },
    );
    await using _desktop = await desktop();
    await using screen = await render(page());

    const why = screen.getByRole("region", { name: "Why it paused" });
    await expect.element(why).toMatchTextContent(/Paused at apply.*3rd try.*waits for you/);
    await expect.element(why).toMatchTextContent("503");
    // The failed agent's transcript is there to read before choosing.
    await expect.element(screen.getByRole("button", { name: "Transcript" })).toBeVisible();
    await expect.element(screen.getByText("Paused at lint")).not.toBeInTheDocument();
    await why.getByRole("button", { name: "Resume" }).click();

    await vi.waitFor(() =>
      expect(state.commands).toEqual([["workflow resume", { runId: "sync" }]]),
    );
  });

  it("draws a finished run as a flow, and shows the step that is picked", async () => {
    setup(
      {
        runs: [
          run({
            runId: "fix",
            title: "Check design document",
            status: "completed",
            result: "saved design note",
            endedAt: at(12),
          }),
        ],
        questions: [],
      },
      {
        fix: [
          step({ name: "load", kind: "step" }),
          step({ name: "inspect-inputs", kind: "step" }),
          step({
            name: "triage",
            kind: "agent",
            endedAt: at(3),
            threadId: "thread-1",
            said: "Reproduced on main.",
            result: { kind: "bug", reproduced: true },
          }),
          step({
            name: "implement",
            kind: "agent",
            startedAt: at(3),
            endedAt: at(10),
            threadId: "thread-2",
          }),
          step({
            name: "approve",
            kind: "ask",
            startedAt: at(10),
            endedAt: at(11),
            result: { choice: "Fix it", reason: "It hits everyone on Windows" },
          }),
        ],
      },
      { fix: [documentReference] },
    );
    const thread = vi.fn();
    const reference = vi.fn();
    await using screen = await render(page("fix", { thread, reference }, { thread: "thread-1" }));

    // A finished run opens on how it ended; the flow has a node for each step that mattered.
    const happened = screen.getByRole("region", { name: "What happened" });
    await expect.element(happened).toMatchTextContent(/Finished.*saved design note/);
    const flow = screen.getByRole("navigation", { name: "Steps so far" });
    await expect
      .element(flow)
      .toMatchTextContent(
        /load · inspect-inputs.*triage.*Reproduced on main\..*implement.*approve/,
      );

    await flow.getByRole("button", { name: /triage/ }).click();
    const triage = screen.getByRole("region", { name: "triage" });
    await expect.element(triage).toMatchTextContent(/3m 0s.*Reproduced on main\..*kind.*bug/);
    // Its thread is the one open beside the run, and the button says so.
    const transcript = triage.getByRole("button", { name: "Transcript" });
    await expect.element(transcript).toHaveAttribute("aria-pressed", "true");
    await transcript.click();
    expect(thread).toHaveBeenCalledWith("fix", { threadId: "thread-1" });
    // An ordinary document reference keeps its identity and opens beside the run.
    const touched = screen.getByRole("list", { name: "What the run touched" });
    const onRun = touched.getByRole("button", { name: "Design note" });
    await expect.element(onRun).toMatchTextContent(/^Design note$/);
    await onRun.click();
    expect(reference).toHaveBeenCalledWith("fix", documentReference);
    await flow.getByRole("button", { name: /implement/ }).click();
    await screen
      .getByRole("region", { name: "implement" })
      .getByRole("button", { name: "Transcript" })
      .click();
    expect(thread).toHaveBeenLastCalledWith("fix", { threadId: "thread-2" });
    await flow.getByRole("button", { name: /approve/ }).click();
    await expect
      .element(screen.getByRole("region", { name: "approve" }))
      .toMatchTextContent("You said Fix it: It hits everyone on Windows");
    await flow.getByRole("button", { name: /load · inspect-inputs/ }).click();
    await expect
      .element(screen.getByRole("region", { name: "Quick steps" }))
      .toMatchTextContent("loadinspect-inputs");
    await expect
      .element(screen.getByRole("button", { name: "Cancel run" }))
      .not.toBeInTheDocument();
  });

  it("opens an invoked run from its parent's story", async () => {
    setup(
      {
        runs: [
          run({ runId: "rel", title: "Release 1.3", status: "waiting", detail: "check" }),
          run({ runId: "chk", title: "Check web", parentRunId: "rel", parentStep: "check" }),
        ],
        questions: [],
      },
      {
        rel: [
          step({ name: "check/start", kind: "step" }),
          step({ name: "check", kind: "wait", status: "running", endedAt: null }),
        ],
      },
    );
    const select = vi.fn();
    await using screen = await render(page("rel", { select }));

    const invoked = screen.getByRole("region", { name: "Check web" });
    await invoked.getByRole("button", { name: "Open run" }).click();
    expect(select).toHaveBeenCalledWith("chk");
  });

  it("switches between what is under way and everything, one workflow at a time", async () => {
    setup({
      workflows: [
        { name: "release", version: 1, triggers: ["webhook tags"] },
        { name: "report", version: 1, triggers: ["daily at 09:00"] },
      ],
      runs: [
        run({ runId: "rel", title: "Release 1.3" }),
        run({ runId: "old", title: "Release 1.2", status: "completed", endedAt: at(3) }),
      ],
      questions: [],
    });
    await using _desktop = await desktop();
    await using screen = await render(page());

    const runs = screen.getByRole("navigation", { name: "Workflow runs" });
    await expect.element(runs.getByRole("button", { name: /Release 1\.3/ })).toBeVisible();
    await expect
      .element(runs.getByRole("button", { name: /Release 1\.2/ }))
      .not.toBeInTheDocument();
    await screen.getByRole("button", { name: "All", exact: true }).click();
    await expect.element(runs.getByRole("button", { name: /Release 1\.2/ })).toBeVisible();

    // A workflow that has not run is still there to be picked, with what starts it.
    await screen.getByRole("combobox", { name: "Workflow" }).click();
    await screen.getByRole("option", { name: "report" }).click();
    await expect.element(screen.getByText("Starts on daily at 09:00")).toBeVisible();
    await expect.element(runs).toMatchTextContent("Has not run yet.");
  });
});
