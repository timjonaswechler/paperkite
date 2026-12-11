import {
  AuthOrchestrationOperateScope,
  ProjectId,
  ThreadId,
  type AuthEnvironmentScope,
  type EditorId,
} from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { act } from "../../test/render";
import { renderWithNetwork as render } from "../../test/w02NetworkRender";
import { makeServerConfig } from "../../test/fakeServer";
import type { ServerConfig } from "@t3tools/contracts/single-server";
import { useRightPanelStore } from "../rightPanelStore";

const state = vi.hoisted(() => ({
  allowed: true,
  listeners: new Set<() => void>(),
  openEditor: vi.fn(),
  search: vi.fn(),
  choose: vi.fn(),
  openFile: vi.fn(),
  openExternal: vi.fn(),
  copy: vi.fn(),
}));

vi.mock(import("../state/use-atom-query-runner"), async (original) => ({
  ...(await original()),
  useAtomQueryRunner: (() => state.search) as never,
}));
vi.mock(import("../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => state.openEditor) as never,
}));
vi.mock(import("../state/session"), async (original) => {
  const { useSyncExternalStore } = await import("react");
  const readServerScope = (scope: AuthEnvironmentScope) =>
    scope !== AuthOrchestrationOperateScope || state.allowed;
  return {
    ...(await original()),
    readServerScope,
    useServerScope: (scope: AuthEnvironmentScope) =>
      useSyncExternalStore(
        (listener) => {
          state.listeners.add(listener);
          return () => state.listeners.delete(listener);
        },
        () => readServerScope(scope),
      ),
  };
});
vi.mock(import("../state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const config = Atom.make(() => serverConfig);
  return {
    ...actual,
    serverConfigAtom: config,
    server: { ...actual.server, configValueAtom: config },
  };
});
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [{ id: projectId }]) as never,
}));
vi.mock(import("../hooks/useLocalStorage"), async (original) => ({
  ...(await original()),
  useLocalStorage: (() => ["vscode", vi.fn()]) as never,
  getLocalStorageItem: (() => "vscode") as never,
}));
vi.mock(import("../localApi"), async (original) => ({
  ...(await original()),
  readLocalApi: () =>
    ({
      contextMenu: { show: state.choose },
      shell: { openExternal: state.openExternal },
    }) as never,
}));
vi.mock(import("../env"), async (original) => ({ ...(await original()), isElectron: true }));

import ChatMarkdown from "./ChatMarkdown";
import { MarkdownFileLink } from "./chat/MarkdownFileLink";

const threadRef = {
  threadId: ThreadId.make("thread"),
};
const projectId = ProjectId.make("project");
const pullRequestUrl = "https://github.com/example/repo/pull/42";
const serverConfig: ServerConfig = {
  ...makeServerConfig(),
  availableEditors: ["vscode", "file-manager"] as readonly EditorId[],
  shellRevealInFileManager: true,
  shellRevealInFileManagerKind: "files",
};

function setup() {
  using stack = new DisposableStack();
  state.allowed = true;
  state.listeners.clear();
  state.openEditor.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.search.mockReset().mockResolvedValue(AsyncResult.success({ entries: [] }));
  state.choose.mockReset().mockResolvedValue(null);
  state.openFile.mockReset();
  state.openExternal.mockReset().mockResolvedValue(undefined);
  state.copy.mockReset().mockResolvedValue(undefined);
  const { openFile } = useRightPanelStore.getState();
  useRightPanelStore.setState({ openFile: state.openFile });
  stack.defer(() => useRightPanelStore.setState({ openFile }));
  stack.use(vi.spyOn(navigator.clipboard, "writeText").mockImplementation(state.copy));
  stack.use(
    vi.spyOn(navigator.clipboard, "write").mockImplementation(async (items) => {
      const item = items[0]!;
      await state.copy(await (await item.getType("text/plain")).text());
    }),
  );
  return stack.move();
}

async function renderMarkdown(text: string) {
  const screen = await render(<ChatMarkdown cwd="/work" threadRef={threadRef} text={text} />);
  const anchor = () => screen.container.querySelector("a")!;
  return Object.assign(screen, {
    anchor,
    openContextMenu: () =>
      act(async () => {
        anchor().dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: 10,
            clientY: 10,
          }),
        );
      }),
  });
}

function offeredActions() {
  return state.choose.mock.lastCall![0].map((item: { id: string }) => item.id);
}

async function setAllowed(allowed: boolean) {
  await act(async () => {
    state.allowed = allowed;
    for (const listener of state.listeners) listener();
  });
}

it("removes host actions after revocation while keeping file preview and copying", async () => {
  using _setup = setup();
  await using screen = await renderMarkdown("[Readme](docs/readme.md)");
  await screen.openContextMenu();
  expect(offeredActions()).toEqual(["open", "reveal", "copy-relative", "copy-full"]);
  await setAllowed(false);
  state.choose.mockResolvedValue("copy-full");
  await screen.openContextMenu();
  expect(offeredActions()).toEqual(["copy-relative", "copy-full"]);
  await vi.waitFor(() => expect(state.copy).toHaveBeenCalledWith("/work/docs/readme.md"));
  await act(async () => screen.anchor().click());
  expect(state.openFile).toHaveBeenCalledWith(threadRef, "docs/readme.md", undefined);
  expect(state.openEditor).not.toHaveBeenCalled();
});

it.each(["[Docs](https://example.com/docs)", "[Readme](docs/readme.md)"])(
  "tells the native menu for %s whether the keyboard opened it",
  async (text) => {
    using _setup = setup();
    await using screen = await renderMarkdown(text);
    screen.anchor().focus();
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    await vi.waitFor(() => expect(state.choose.mock.lastCall?.[2]).toBe("keyboard"));
    await userEvent.click(screen.anchor(), { button: "right" });
    await vi.waitFor(() => expect(state.choose.mock.lastCall?.[2]).toBe("mouse"));
  },
);

it("does not launch an editor after revocation during a native context menu", async () => {
  using _setup = setup();
  let choose: (action: string) => void = () => {
    throw new Error("Menu not opened");
  };
  state.choose.mockImplementationOnce(
    () =>
      new Promise<string>((resolve) => {
        choose = resolve;
      }),
  );
  await using screen = await renderMarkdown("[Readme](docs/readme.md)");
  await screen.openContextMenu();
  expect(offeredActions()).toContain("open");
  await act(async () => {
    state.allowed = false;
    choose("open");
  });
  expect(state.openEditor).not.toHaveBeenCalled();
});

it("does not reveal a file after revocation during its workspace lookup", async () => {
  using _setup = setup();
  let finishLookup: () => void = () => {
    throw new Error("Lookup not started");
  };
  state.search.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishLookup = () => resolve(AsyncResult.success({ entries: [] }));
      }),
  );
  state.choose.mockResolvedValue("reveal");
  await using screen = await renderMarkdown("[Readme](readme.md)");
  await screen.openContextMenu();
  expect(state.search).toHaveBeenCalledOnce();
  await act(async () => {
    state.allowed = false;
    finishLookup();
  });
  expect(state.openEditor).not.toHaveBeenCalled();
});

it.each(["link-to-thread", "unlink-from-thread"])(
  "never offers or executes the retired %s action, regardless of host permissions",
  async (action) => {
    using _setup = setup();
    state.choose.mockResolvedValue(action);
    await using screen = await renderMarkdown(`[Review](${pullRequestUrl})`);
    await screen.openContextMenu();
    expect(offeredActions()).not.toContain(action);
    expect(state.openEditor).not.toHaveBeenCalled();
    await setAllowed(false);
    await screen.openContextMenu();
    expect(offeredActions()).not.toContain(action);
    expect(state.openEditor).not.toHaveBeenCalled();
  },
);

it("preserves keyboard activation of a file-options button", async () => {
  using _setup = setup();
  await using screen = await render(
    <MarkdownFileLink
      href="readme.md"
      targetPath="readme.md"
      iconPath="readme.md"
      workspaceRelativePath="readme.md"
      panelPath={null}
      label="Readme"
      copyMarkdown="[Readme](readme.md)"
      theme="dark"
      onOpenInPanel={vi.fn()}
      resolveCopyPaths={async () => ({ relativePath: "readme.md", fullPath: "/work/readme.md" })}
      openInEditorMenuLabel="Open in editor"
    />,
  );
  const button = screen.container.querySelector("button")!;
  button.focus();
  for (const key of ["{Enter}", " "]) {
    await userEvent.keyboard(key);
    await vi.waitFor(() => expect(state.choose.mock.lastCall?.[2]).toBe("keyboard"));
    state.choose.mockClear();
  }
  await userEvent.click(button);
  await vi.waitFor(() => expect(state.choose.mock.lastCall?.[2]).toBe("mouse"));
});

it("opens an editor link over the desktop bridge on a click and on a middle-click", async () => {
  using _setup = setup();
  const href = "vscode://file/work/docs/readme.md:3";
  await using screen = await renderMarkdown(`[Open in editor](${href})`);
  for (const [type, button] of [
    ["click", 0],
    ["auxclick", 1],
  ] as const) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button });
    await act(async () => screen.anchor().dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(state.openExternal).toHaveBeenLastCalledWith(href);
  }
  expect(state.openExternal).toHaveBeenCalledTimes(2);
});
