import { createMemoryHistory } from "@tanstack/react-router";
import {
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderThreadId,
  type OrchestrationV2ProviderThread,
} from "@t3tools/contracts/single-server";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The route loads ChatView lazily, and its first transform (React Compiler over ~4k lines)
// takes 6-11s; importing it here keeps that out of the test's timeout.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  makeServerConfig,
  dispatchedCommands,
  installFakeServer,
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

const CODEX_PROVIDER = makeServerConfig().providers[0]!;
const CLAUDE_PROVIDER = {
  ...CODEX_PROVIDER,
  instanceId: ProviderInstanceId.make("claudeAgent"),
  driver: ProviderDriverKind.make("claudeAgent"),
  models: [
    { slug: "claude-opus-4-6", name: "Claude Opus 4.6", isCustom: false, capabilities: null },
  ],
  slashCommands: [{ name: "compact" }],
};
const CLAUDE = ProviderInstanceId.make("claudeAgent");
const CLAUDE_DRIVER = ProviderDriverKind.make("claudeAgent");

/** A Claude thread whose 250k-token context went cold long ago, with its native thread kept for handoff. */
function coldClaudeThread(threadId = "thread-claude") {
  const thread = threadWithHistory(threadId, 3, {
    instanceId: CLAUDE,
    model: "claude-opus-4-6",
  });
  const at = DateTime.makeUnsafe("2026-03-17T19:12:28.000Z");
  const providerThread: OrchestrationV2ProviderThread = {
    id: ProviderThreadId.make("provider-thread-claude"),
    driver: CLAUDE_DRIVER,
    providerInstanceId: CLAUDE,
    providerSessionId: null,
    appThreadId: thread.id,
    ownerNodeId: null,
    nativeThreadRef: { driver: CLAUDE_DRIVER, nativeId: "native-claude", strength: "strong" },
    nativeConversationHeadRef: null,
    status: "idle",
    firstRunOrdinal: 1,
    lastRunOrdinal: 3,
    handoffIds: [],
    forkedFrom: null,
    pendingBackgroundTasks: [],
    contextUsage: { usedTokens: 250_000, maxTokens: 1_000_000 },
    nativeMetadata: null,
    goal: null,
    createdAt: at,
    updatedAt: at,
  };
  return { ...thread, providerThreads: [providerThread] };
}

it("sends a Codex follow-up on a cold Claude thread without compacting first", async () => {
  const thread = coldClaudeThread();
  await using _server = installFakeServer([thread], {
    acceptCommands: true,
    providers: [CLAUDE_PROVIDER, CODEX_PROVIDER],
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
  await expect.element(page.getByText(`Answer 2 for ${thread.id}.`)).toBeVisible();
  const compactAndSend = page.getByRole("button", { name: "Compact and send" });
  await expect.element(compactAndSend).toBeVisible();

  await page.getByRole("button", { name: "Claude Opus 4.6", exact: true }).click();
  // The picker lists only the active provider's models until you search.
  await userEvent.type(page.getByPlaceholder("Search models..."), "GPT-5.4");
  await page.getByRole("option", { name: "GPT-5.4", exact: false }).click();
  await expect.element(page.getByRole("button", { name: "GPT-5.4", exact: true })).toBeVisible();
  await expect.element(compactAndSend).not.toBeInTheDocument();
  // Picking a model leaves the composer's settings menu open.
  await userEvent.keyboard("{Escape}");

  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.type(editor, "keep going");
  await userEvent.keyboard("{Enter}");

  const messages = () =>
    dispatchedCommands().flatMap((command) =>
      command.type === "message.dispatch"
        ? [{ text: command.text, instanceId: command.modelSelection?.instanceId }]
        : [],
    );
  const sent = { text: "keep going", instanceId: CODEX_PROVIDER.instanceId };
  await vi.waitFor(() => expect(messages()).toContainEqual(sent));
  expect(messages()).toEqual([sent]);
  await Promise.all(sends.completions);
  expect(dispatchedCommands().filter((command) => command.type === "message.dispatch")).toEqual([
    expect.objectContaining({
      threadId: thread.id,
      text: "keep going",
      modelSelection: { instanceId: CODEX_PROVIDER.instanceId, model: "gpt-5.4" },
    }),
  ]);
  expect(
    dispatchedCommands().find((command) => command.type === "message.dispatch"),
  ).not.toHaveProperty("freshContext");
});

it("drops the compact offer on a cold Claude thread while /clear is armed", async () => {
  // At phone width, dismissing the fresh-session notice collapses the composer and hides the chip.
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 800);
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  // The first test's model pick stays on thread-claude's draft, so this one uses its own thread.
  const thread = coldClaudeThread("thread-claude-cleared");
  await using _server = installFakeServer([thread], {
    providers: [CLAUDE_PROVIDER],
    acceptCommands: true,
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
  await expect.element(page.getByText(`Answer 2 for ${thread.id}.`)).toBeVisible();
  const chip = page.getByRole("button", { name: "Compact 250k tokens of history before sending" });
  const compactAndSend = page.getByRole("button", { name: "Compact and send" });
  await expect.element(chip).toBeVisible();
  await expect.element(compactAndSend).toBeVisible();

  const editor = page.getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.type(editor, "/clear");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Your next message starts a fresh session")).toBeVisible();
  await expect.element(chip).not.toBeInTheDocument();
  await expect.element(compactAndSend).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Submit message" })).toBeVisible();

  await page.getByRole("button", { name: "Keep the current session" }).click();
  await expect.element(chip).toBeVisible();
  await expect.element(compactAndSend).toBeVisible();
  await userEvent.click(editor);
  await userEvent.type(editor, "/clear");
  await userEvent.keyboard("{Enter}");
  await expect.element(chip).not.toBeInTheDocument();
  await userEvent.type(editor, "fresh context");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(dispatchedCommands().filter((command) => command.type === "message.dispatch")).toEqual([
      expect.objectContaining({
        threadId: thread.id,
        text: "fresh context",
        freshContext: true,
        modelSelection: { instanceId: CLAUDE, model: "claude-opus-4-6" },
      }),
    ]),
  );
  await Promise.all(sends.completions);
  await expect.element(page.getByText(`Answer 2 for ${thread.id}.`)).toBeVisible();
});
