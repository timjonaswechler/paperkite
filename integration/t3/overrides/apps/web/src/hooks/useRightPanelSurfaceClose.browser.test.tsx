import { ThreadId, type ThreadRef } from "@t3tools/contracts/single-server";
import { threadKey } from "@t3tools/client-runtime/single-server/references";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { act } from "../../test/render";
import { renderWithNetwork as render } from "../../test/w02NetworkRender";
import { selectThreadRightPanelState, useRightPanelStore } from "../rightPanelStore";
import { useTerminalUiStateStore } from "../terminalUiStateStore";
import { useRightPanelSurfaceClose } from "./useRightPanelSurfaceClose";

const fixture = vi.hoisted(() => ({
  confirm: (_labels: readonly string[]): Promise<boolean> => Promise.resolve(false),
  connected: true,
  sessions: new Map<string, string>(),
  failClose: false,
}));
vi.mock("../lib/terminalCloseConfirm", () => ({
  confirmTerminalClose: (labels: readonly string[]) => fixture.confirm(labels),
}));
vi.mock("../components/ChatView.logic", () => ({
  agentControlledBrowserCloseConfirmation: () => null,
}));
vi.mock("../browser/previewRuntime", () => ({ rendersServerTabNatively: () => false }));
vi.mock("../state/session", () => ({
  useServerScope: () => fixture.connected,
  readServerScope: () => fixture.connected,
}));
vi.mock("../state/entities", () => ({
  useQuietThreadShell: () => null,
  useProject: () => null,
  readThreadShell: () => null,
}));
vi.mock("../state/terminalSessions", () => ({ useKnownTerminalSessions: () => null }));
vi.mock("../state/use-atom-command", () => ({
  useAtomCommand:
    (_command: unknown, label: string) =>
    async (request: { threadId: string; terminalId: string; data?: string }) => {
      const key = `${request.threadId}/${request.terminalId}`;
      if (label === "terminal close" && fixture.failClose)
        return AsyncResult.failure(Cause.fail(new Error("Close failed")));
      if (label === "terminal close" || label === "terminal write") fixture.sessions.delete(key);
      return { _tag: "Success" };
    },
}));
// The commands are replaced above; importing their runtime would connect a client.
vi.mock("../state/terminal", () => ({ terminal: { open: {}, close: {}, write: {} } }));
vi.mock("../state/preview", () => ({ preview: { close: {} } }));
vi.mock("../state/threads", () => ({ threadCommands: { delete: {} } }));
vi.mock("../state/shell", () => ({ serverShell: { stateValueAtom: null } }));

function setup(mode: "single" | "all") {
  fixture.connected = true;
  fixture.sessions = new Map();
  fixture.failClose = false;
  useRightPanelStore.setState({ byThreadKey: {} });
  useTerminalUiStateStore.setState({ terminalUiStateByThreadKey: {} });
  const original: ThreadRef = {
    threadId: ThreadId.make("thread-a"),
  };
  const other: ThreadRef = {
    threadId: ThreadId.make("thread-b"),
  };
  for (const ref of [original, other]) {
    fixture.sessions.set(`${ref.threadId}/term-1`, "history to preserve");
    useRightPanelStore.getState().openTerminal(ref, "term-1");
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
      terminalLabelsById: new Map(),
    });
    return (
      <button onClick={() => (mode === "all" ? closeAllSurfaces() : closeSurface(surface))}>
        Close original terminal
      </button>
    );
  }
  return { original, other, Harness, resolve };
}

it.each([
  { mode: "single", failClose: false },
  { mode: "single", failClose: true },
  { mode: "all", failClose: false },
  { mode: "all", failClose: true },
] as const)(
  "keeps a pending $mode close on its original thread, fallback=$failClose",
  async ({ mode, failClose }) => {
    const { original, other, Harness, resolve } = setup(mode);
    fixture.failClose = failClose;
    await using screen = await render(<Harness threadRef={original} />);
    await screen.getByRole("button").click();
    expect(fixture.sessions.size).toBe(2);
    await screen.rerender(<Harness threadRef={other} />);
    await act(async () => {
      resolve(true);
    });
    expect([...fixture.sessions]).toEqual([["thread-b/term-1", "history to preserve"]]);
    const panels = useRightPanelStore.getState().byThreadKey;
    expect(selectThreadRightPanelState(panels, original).surfaces).toEqual([]);
    expect(selectThreadRightPanelState(panels, other).surfaces).toHaveLength(1);
  },
);

it.each([
  { mode: "single", outcome: "cancel" },
  { mode: "single", outcome: "disconnected" },
  { mode: "all", outcome: "cancel" },
  { mode: "all", outcome: "disconnected" },
] as const)(
  "leaves both sessions intact when $mode confirmation is $outcome",
  async ({ mode, outcome }) => {
    const { original, other, Harness, resolve } = setup(mode);
    await using screen = await render(<Harness threadRef={original} />);
    await screen.getByRole("button").click();
    expect(fixture.sessions.size).toBe(2);
    await screen.rerender(<Harness threadRef={other} />);
    if (outcome === "disconnected") fixture.connected = false;
    await act(async () => {
      resolve(outcome !== "cancel");
    });
    expect(fixture.sessions.size).toBe(2);
    expect(useRightPanelStore.getState().byThreadKey[threadKey(other)]?.surfaces).toHaveLength(1);
  },
);
