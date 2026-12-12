import { ThreadId, type ThreadRef } from "@t3tools/contracts/single-server";
import { expect, it, vi } from "vite-plus/test";
import { act } from "../../test/render";
import { renderWithNetwork as render } from "../../test/w02NetworkRender";
import { selectThreadRightPanelState, useRightPanelStore } from "../rightPanelStore";
import { useRightPanelSurfaceClose } from "./useRightPanelSurfaceClose";

const fixture = vi.hoisted(() => ({
  confirm: (): Promise<boolean> => Promise.resolve(false),
  closed: [] as string[],
}));
vi.mock("../localApi", () => ({
  readLocalApi: () => ({ dialogs: { confirm: () => fixture.confirm() } }),
}));
vi.mock("../components/preview/closePreviewSession", () => ({
  closePreviewSession: async ({ threadRef }: { threadRef: ThreadRef }) => {
    fixture.closed.push(threadRef.threadId);
  },
}));
vi.mock("../components/ChatView.logic", () => ({
  agentControlledBrowserCloseConfirmation: () => "Close browser?",
}));
vi.mock("../state/session", () => ({ useServerScope: () => true, readServerScope: () => true }));
vi.mock("../state/entities", () => ({ readThreadShell: () => null }));
vi.mock("../state/use-atom-command", () => ({ useAtomCommand: () => vi.fn() }));
vi.mock("../state/preview", () => ({ preview: { close: {} } }));
vi.mock("../state/threads", () => ({ threadCommands: { delete: {} } }));
vi.mock("../state/shell", () => ({ serverShell: { stateValueAtom: null } }));

function setup(mode: "single" | "all") {
  fixture.closed = [];
  useRightPanelStore.setState({ byThreadKey: {} });
  const original: ThreadRef = {
    threadId: ThreadId.make("thread-a"),
  };
  const other: ThreadRef = {
    threadId: ThreadId.make("thread-b"),
  };
  for (const ref of [original, other]) {
    useRightPanelStore.getState().openBrowser(ref, "tab-1");
  }
  const surface = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, original)
    .surfaces[0]!;
  let resolve!: (confirmed: boolean) => void;
  const confirmation = new Promise<boolean>((done) => {
    resolve = done;
  });
  fixture.confirm = () => confirmation;
  function Harness({ threadRef }: { threadRef: ThreadRef }) {
    const { closeSurface, closeAllSurfaces } = useRightPanelSurfaceClose({
      threadRef,
    });
    return (
      <button onClick={() => (mode === "all" ? closeAllSurfaces() : closeSurface(surface))}>
        Close original browser
      </button>
    );
  }
  return { original, other, Harness, resolve };
}

it.each([
  { mode: "single", confirmed: false },
  { mode: "single", confirmed: true },
  { mode: "all", confirmed: false },
  { mode: "all", confirmed: true },
] as const)(
  "keeps a pending $mode browser close on its original thread, confirmed=$confirmed",
  async ({ mode, confirmed }) => {
    const { original, other, Harness, resolve } = setup(mode);
    await using screen = await render(<Harness threadRef={original} />);
    await screen.getByRole("button").click();
    expect(fixture.closed).toEqual([]);
    await screen.rerender(<Harness threadRef={other} />);
    await act(async () => {
      resolve(confirmed);
    });
    expect(fixture.closed).toEqual(confirmed ? [original.threadId] : []);
    const panels = useRightPanelStore.getState().byThreadKey;
    expect(selectThreadRightPanelState(panels, original).surfaces).toHaveLength(confirmed ? 0 : 1);
    expect(selectThreadRightPanelState(panels, other).surfaces).toHaveLength(1);
  },
);
