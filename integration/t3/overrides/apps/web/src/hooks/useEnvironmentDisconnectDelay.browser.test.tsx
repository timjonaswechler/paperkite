import { describe, expect, it, vi } from "vite-plus/test";

import { act, fakeTimers } from "../../test/render";
import { renderWithNetwork as render } from "../../test/w02NetworkRender";
import { useServerStateHeldFor } from "./useEnvironmentDisconnectDelay";

const first = "reconnecting";
const second = "disconnected";

function Probe(props: { state: string | null }) {
  const held = useServerStateHeldFor(props.state, 1_000);
  return <output>{held ? "held" : "waiting"}</output>;
}

describe("useServerStateHeldFor", () => {
  it("restarts the delay whenever the server state changes", async () => {
    await using screen = await render(<Probe state={first} />, {
      // A bare hook probe; nothing here navigates.
      router: false,
    });
    using _timers = fakeTimers();
    await screen.rerender(<Probe state={second} />);
    await expect.element(screen.getByText("waiting")).toBeInTheDocument();

    await act(() => vi.advanceTimersByTime(999));
    await expect.element(screen.getByText("waiting")).toBeInTheDocument();

    await act(() => vi.advanceTimersByTime(1));
    await expect.element(screen.getByText("held")).toBeInTheDocument();

    await screen.rerender(<Probe state={null} />);
    await expect.element(screen.getByText("waiting")).toBeInTheDocument();
    await screen.rerender(<Probe state={second} />);
    await expect.element(screen.getByText("waiting")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTime(1_000));
    await expect.element(screen.getByText("held")).toBeInTheDocument();
  });
});
