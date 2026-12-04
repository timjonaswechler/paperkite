import { threadRef } from "@t3tools/client-runtime/single-server/references";
import { RuntimeRequestId, ThreadId } from "@t3tools/contracts/single-server";
import { expect, it, vi } from "vite-plus/test";

import { installFakeServer } from "../../../test/fakeServer";
import { render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { useThreadShell } from "../../state/entities";
import { useServerConfig } from "../../state/server";
import { useServerAccessState } from "../../state/session";

vi.mock(import("~/lib/runtime"), async (original) => {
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
    import("../../../test/fakeServer"),
    import("effect/Layer"),
  ]);
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

import { ComposerPendingUserInputPanel } from "./ComposerPendingUserInputPanel";

type Question = {
  header: string;
  question: string;
  options: { label: string; description: string; preview?: string }[];
};
const ref = threadRef(ThreadId.make("thread"));

function QuestionConnection() {
  const access = useServerAccessState();
  const config = useServerConfig();
  const shell = useThreadShell(ref);
  return (
    <output aria-label="Question transport">
      {access.data.connected && config !== null && shell !== null ? "ready" : "pending"}
    </output>
  );
}

async function renderPanel(questions: Question[], questionIndex = 0) {
  await using stack = new AsyncDisposableStack();
  stack.use(
    installFakeServer([{ id: ref.threadId, title: "Question directions", runs: [], items: [] }], {
      providers: [],
    }),
  );
  const screen = stack.use(
    await render(
      <AppAtomRegistryProvider>
        <QuestionConnection />
        <ComposerPendingUserInputPanel
          pendingUserInputs={[
            {
              requestId: RuntimeRequestId.make("question-direction"),
              createdAt: "2026-10-23T00:00:00.000Z",
              dismissible: false,
              responseCapability: "live",
              questions: questions.map((question, index) => ({
                ...question,
                id: `question-${index}`,
                multiSelect: false,
              })),
            },
          ]}
          cwd={undefined}
          threadRef={ref}
          respondingRequestIds={[]}
          answers={{}}
          questionIndex={questionIndex}
          onToggleOption={() => {}}
          onAdvance={() => {}}
          onDismiss={() => {}}
        />
      </AppAtomRegistryProvider>,
    ),
  );
  await expect
    .element(screen.getByRole("status", { name: "Question transport" }))
    .toHaveTextContent("ready");
  const ownership = stack.move();
  return { ...screen, [Symbol.asyncDispose]: () => ownership.disposeAsync() };
}

// Real renderer/layout over synthetic app transport, not question or issue execution.
it("reads a mostly Hebrew question set right to left", async () => {
  await using screen = await renderPanel([
    {
      header: "גישה",
      question: "איך לבצע את המיגרציה?",
      options: [
        {
          label: "React Server Components בכל המסכים של האפליקציה",
          description: "מסך אחד בכל פעם",
        },
        { label: "Keep it on React 18", description: "English only" },
      ],
    },
  ]);

  const text = (value: string) => screen.getByText(value, { exact: true });
  await expect.element(text("גישה")).toHaveStyle({ direction: "rtl" });
  await expect
    .element(text("React Server Components בכל המסכים של האפליקציה"))
    .toHaveStyle({ direction: "rtl" });
  await expect.element(text("מסך אחד בכל פעם")).toHaveStyle({ direction: "rtl" });
  await expect
    .element(screen.getByRole("button", { name: /React Server/ }))
    .toHaveStyle({ direction: "rtl" });
  await expect.element(text("Keep it on React 18")).toHaveStyle({ direction: "ltr" });

  await screen.getByTitle("Hide the question and its options").click();
  await expect.element(text("איך לבצע את המיגרציה?")).toHaveStyle({ direction: "rtl" });
});

it("keeps one direction for the whole set when a single question is Hebrew", async () => {
  await using screen = await renderPanel(
    [
      {
        header: "Migration",
        question: "How should we move to React Server Components?",
        options: [
          { label: "Screen by screen", description: "Lower risk, each step tested alone." },
          { label: "Server Actions for all forms first", description: "Then the rest." },
        ],
      },
      {
        header: "גרסה",
        question: "בחר גרסה",
        options: [{ label: "גרסה 3 (חדשה!)", description: "!!!" }],
      },
    ],
    1,
  );

  await expect
    .element(screen.getByRole("button", { name: /גרסה 3/ }))
    .toHaveStyle({ direction: "ltr" });
  await expect
    .element(screen.getByText("גרסה 3 (חדשה!)", { exact: true }))
    .toHaveStyle({ direction: "rtl" });
});

it("shows an option's preview so the user can see what they are approving", async () => {
  await using screen = await renderPanel([
    {
      header: "Issue",
      question: "Approve this issue title and body?",
      options: [
        {
          label: "Approve",
          description: "File it as drafted.",
          preview: "Title: Login fails\n\nBody: A quote in the password breaks login.",
        },
        { label: "Cancel", description: "Do not file it." },
      ],
    },
  ]);

  await screen.getByRole("button", { name: /Approve/ }).hover();
  await expect
    .element(screen.getByText("A quote in the password breaks login.", { exact: false }))
    .toBeVisible();
});
