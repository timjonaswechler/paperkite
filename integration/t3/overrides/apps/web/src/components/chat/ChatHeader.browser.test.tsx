import type { RpcInput, RpcSuccess } from "@t3tools/client-runtime/single-server/rpc";
import { threadRef } from "@t3tools/client-runtime/single-server/references";
import { ORCHESTRATION_V2_WS_METHODS, ThreadId } from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { answerRpc, installFakeServer } from "../../../test/fakeServer";
import { act, render } from "../../../test/render";
import { ensureLocalApi } from "../../localApi";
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

import { ChatHeader } from "./ChatHeader";

const threadId = ThreadId.make("thread");
const ref = threadRef(threadId);
const dispatchTag = ORCHESTRATION_V2_WS_METHODS.dispatchCommand;

async function setup() {
  await using stack = new AsyncDisposableStack();
  stack.use(
    installFakeServer([{ id: threadId, title: "New thread", runs: [], items: [] }], {
      providers: [],
    }),
  );
  const persisted = { title: "New thread" };
  const requests: RpcInput<typeof dispatchTag>[] = [];
  const written = Promise.withResolvers<void>();
  let sequence = 1;
  stack.use(
    answerRpc(dispatchTag, (command) =>
      Effect.sync(() => {
        requests.push(command);
        if (
          command.type !== "thread.metadata.update" ||
          command.threadId !== threadId ||
          command.title === undefined
        ) {
          throw new Error("Unexpected synthetic header command.");
        }
        persisted.title = command.title;
        written.resolve();
        const receipt: RpcSuccess<typeof dispatchTag> = { sequence: ++sequence };
        return receipt;
      }),
    ),
  );
  // Spy only on actual external IO methods; the complete LocalApi and real menu
  // controller remain in use, and no native OS menu or desktop bridge is invoked.
  const menu = stack.use(vi.spyOn(ensureLocalApi().contextMenu, "show").mockResolvedValue(null));
  stack.use(vi.spyOn(ensureLocalApi().contextMenu, "close").mockResolvedValue(undefined));
  const ownership = stack.move();
  return {
    persisted,
    requests,
    written: written.promise,
    menu,
    [Symbol.asyncDispose]: () => ownership.disposeAsync(),
  };
}

function HeaderConnection() {
  const access = useServerAccessState();
  const config = useServerConfig();
  const shell = useThreadShell(ref);
  return (
    <output aria-label="Header transport">
      {access.data.connected && config !== null && shell !== null ? "ready" : "pending"}
    </output>
  );
}

function header(title: string) {
  return (
    <AppAtomRegistryProvider>
      <HeaderConnection />
      <ChatHeader
        activeThreadId={threadId}
        activeThreadTitle={title}
        isServerThread
        activeProject={null}
        parentThreadLink={null}
        onOpenThread={() => {}}
        rightPanelOpen={false}
        onNewThreadInProject={() => {}}
      />
      <div tabIndex={0}>Outside rename</div>
    </AppAtomRegistryProvider>
  );
}

async function renderHeader(title: string) {
  await using stack = new AsyncDisposableStack();
  const screen = stack.use(await render(header(title)));
  await expect
    .element(screen.getByRole("status", { name: "Header transport" }))
    .toHaveTextContent("ready");
  const ownership = stack.move();
  return { ...screen, [Symbol.asyncDispose]: () => ownership.disposeAsync() };
}

// Synthetic client interaction/request tests, not native IPC/OS menus or persistence.
it.each(["blur", "Enter"] as const)(
  "preserves a concurrent title update when an untouched rename ends with %s",
  async (finish) => {
    await using fixture = await setup();
    const { persisted } = fixture;
    await using screen = await renderHeader(persisted.title);
    await screen.getByRole("button", { name: "Thread actions for New thread" }).dblClick();
    const input = screen.getByRole("textbox", { name: "Thread title" });
    await expect.element(input).toHaveValue("New thread");

    persisted.title = "Fix login redirect";
    await screen.rerender(header(persisted.title));
    if (finish === "Enter") await userEvent.keyboard("{Enter}");
    else await screen.getByText("Outside rename").click();

    await expect.element(input).not.toBeInTheDocument();
    expect(persisted.title).toBe("Fix login redirect");
    expect(fixture.requests).toEqual([]);

    await screen.rerender(header(persisted.title));
    await screen.getByRole("button", { name: "Thread actions for Fix login redirect" }).dblClick();
    await screen.getByRole("textbox", { name: "Thread title" }).fill("My edited title");
    persisted.title = "Another concurrent title";
    await screen.rerender(header(persisted.title));
    await userEvent.keyboard("{Enter}");
    await expect
      .element(screen.getByRole("textbox", { name: "Thread title" }))
      .not.toBeInTheDocument();
    await fixture.written;
    expect(persisted.title).toBe("My edited title");
    expect(fixture.requests).toEqual([
      {
        type: "thread.metadata.update",
        commandId: expect.any(String),
        threadId,
        title: "My edited title",
      },
    ]);
  },
);

it("opens the thread menu on a desktop title click without waiting", async () => {
  await using fixture = await setup();
  const choice = Promise.withResolvers<null>();
  using _finish = { [Symbol.dispose]: () => choice.resolve(null) };
  fixture.menu.mockReturnValue(choice.promise);
  await using screen = await renderHeader("New thread");
  await act(() => {
    screen.container
      .querySelector<HTMLButtonElement>('button[aria-label="Thread actions for New thread"]')!
      .click();
    // The actual common IO method is invoked in the click's own turn even though
    // its real-method reply promise remains pending. This is not an IPC test.
    expect(fixture.menu).toHaveBeenCalledOnce();
  });
  expect(fixture.requests).toEqual([]);
});

it("keeps the Escape that cancels a rename from also reaching window shortcuts", async () => {
  await using fixture = await setup();
  const { persisted } = fixture;
  await using screen = await renderHeader(persisted.title);
  await screen.getByRole("button", { name: "Thread actions for New thread" }).dblClick();
  const input = screen.getByRole("textbox", { name: "Thread title" });
  await input.fill("Unsaved title");

  // The thread find bar closes from a window keydown listener that skips handled events.
  const windowEscapes: boolean[] = [];
  const recordEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") windowEscapes.push(event.defaultPrevented);
  };
  window.addEventListener("keydown", recordEscape);
  using _listener = {
    [Symbol.dispose]: () => window.removeEventListener("keydown", recordEscape),
  };
  await userEvent.keyboard("{Escape}");

  await expect.element(input).not.toBeInTheDocument();
  expect(persisted.title).toBe("New thread");
  expect(windowEscapes).toEqual([true]);
  expect(fixture.requests).toEqual([]);
});
