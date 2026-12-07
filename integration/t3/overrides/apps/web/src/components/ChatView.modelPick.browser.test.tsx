import { createMemoryHistory } from "@tanstack/react-router";
import { threadRef } from "@t3tools/client-runtime/single-server/references";
import { ProviderInstanceId } from "@t3tools/contracts/single-server";
import { useComposerDraftStore } from "~/composerDraftStore";
import { readThreadShell } from "~/state/entities";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The route loads ChatView lazily, and its first transform (React Compiler over ~4k lines)
// takes 6-11s; importing it here keeps that out of the test's timeout.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  dispatchedCommands,
  installFakeServer,
  makeServerConfig,
  threadWithHistory,
} from "../../test/fakeServer";
import { render } from "../../test/render";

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

// Product connection, descriptor decoding and state stay real above this transport boundary.
vi.mock(import("@t3tools/client-runtime/single-server/session"), async (original) => {
  const actual = await original();
  const { fakeSessionFactory } = await import("../../test/fakeServer");
  const Layer = await import("effect/Layer");
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

const sends = vi.hoisted(() => ({ completions: [] as Promise<void>[] }));
vi.mock(import("./chat/useComposerSend"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useComposerSend: (...args) => {
      const sender = actual.useComposerSend(...args);
      return {
        ...sender,
        onSend: (...input) => {
          const completion = sender.onSend(...input);
          sends.completions.push(completion);
          return completion;
        },
      };
    },
  };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

// Its own file: the app's shell subscription outlives a test, and it must list this thread.
it("a model picked for an existing thread reaches the server before any message is sent", async () => {
  const stored = {
    instanceId: ProviderInstanceId.make("codex"),
    model: "gpt-5.4",
    options: [{ id: "reasoningEffort", value: "high" }],
  };
  const thread = { ...threadWithHistory("thread-model-pick", 1), modelSelection: stored };
  const aliasThread = {
    ...threadWithHistory("thread-model-alias", 1),
    modelSelection: { ...stored, model: "gpt-5-codex" },
  };
  const originalDrafts = useComposerDraftStore.getState();
  using _drafts = { [Symbol.dispose]: () => useComposerDraftStore.setState(originalDrafts, true) };
  const codex = makeServerConfig().providers[0]!;
  await using _server = installFakeServer([thread, aliasThread], {
    acceptCommands: true,
    providers: [
      {
        ...codex,
        models: codex.models.map((model) =>
          model.slug === "gpt-5.4"
            ? {
                ...model,
                capabilities: {
                  optionDescriptors: [
                    {
                      id: "reasoningEffort",
                      label: "Reasoning",
                      type: "select",
                      options: [
                        { id: "medium", label: "Medium", isDefault: true },
                        { id: "high", label: "High" },
                      ],
                    },
                  ],
                },
              }
            : model,
        ),
      },
    ],
  });
  await using _sends = {
    async [Symbol.asyncDispose]() {
      await Promise.all(sends.completions);
      sends.completions.length = 0;
    },
  };
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/threads/${thread.id}`] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await expect.element(page.getByText("Answer 0 for thread-model-pick.")).toBeVisible();

  const modelSets = () =>
    dispatchedCommands().filter((command) => command.type === "thread.model-selection.set");

  await page.getByRole("button", { name: "GPT-5.4, High", exact: true }).click();
  await page.getByRole("option", { name: /GPT-5\.5/ }).click();
  await vi.waitFor(() =>
    expect(modelSets()).toEqual([
      expect.objectContaining({
        threadId: thread.id,
        modelSelection: { instanceId: "codex", model: "gpt-5.5" },
      }),
    ]),
  );

  // A thread stored under an alias keeps its options when its canonical model is picked.
  await userEvent.keyboard("{Escape}");
  expect(dispatchedCommands().filter((command) => command.type === "message.dispatch")).toEqual([]);
  await vi.waitFor(() =>
    expect(readThreadShell(threadRef(thread.id))?.modelSelection).toEqual({
      instanceId: "codex",
      model: "gpt-5.5",
    }),
  );
  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.type(editor, "first selected model");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(dispatchedCommands().filter((command) => command.type === "message.dispatch")).toEqual([
      expect.objectContaining({
        threadId: thread.id,
        text: "first selected model",
        modelSelection: { instanceId: "codex", model: "gpt-5.5" },
      }),
    ]),
  );
  await Promise.all(sends.completions);
  await router.navigate({ href: `/threads/${aliasThread.id}` });
  await expect.element(page.getByText("Answer 0 for thread-model-alias.")).toBeVisible();
  await page.getByRole("button", { name: "GPT-5.4, High", exact: true }).click();
  await page.getByRole("option", { name: /GPT-5\.4/ }).click();
  await vi.waitFor(() =>
    expect(modelSets().at(-1)).toEqual(
      expect.objectContaining({ threadId: aliasThread.id, modelSelection: stored }),
    ),
  );
  await vi.waitFor(() =>
    expect(readThreadShell(threadRef(aliasThread.id))?.modelSelection).toEqual(stored),
  );
  await userEvent.keyboard("{Escape}");
  await userEvent.click(editor);
  await userEvent.type(editor, "alias selected model");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(dispatchedCommands().filter((command) => command.type === "message.dispatch")).toEqual([
      expect.objectContaining({
        threadId: thread.id,
        text: "first selected model",
        modelSelection: { instanceId: "codex", model: "gpt-5.5" },
      }),
      expect.objectContaining({
        threadId: aliasThread.id,
        text: "alias selected model",
        modelSelection: stored,
      }),
    ]),
  );
  await Promise.all(sends.completions);
  await router.navigate({ href: `/legacy-env/${thread.id}` });
  expect(router.state.matches.map((match) => match.routeId)).not.toContain(
    "/_chat/threads/$threadId",
  );
  await expect.element(page.getByText("Answer 0 for thread-model-pick.")).not.toBeInTheDocument();
  expect(
    dispatchedCommands().filter((command) => command.type === "message.dispatch"),
  ).toHaveLength(2);
});
