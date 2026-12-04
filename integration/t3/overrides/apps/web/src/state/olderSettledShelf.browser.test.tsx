import { ProjectId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { renderWithNetwork as render } from "../../test/w02NetworkRender";
import { useOlderSettledShelf } from "./olderSettledShelf";

vi.mock("../../../../packages/client-runtime/src/single-server/session.ts", async (original) => {
  const actual = await original<typeof import("@t3tools/client-runtime/single-server/session")>();
  const { fakeSessionFactory } = await import("../../test/fakeServer");
  const Layer = await import("effect/Layer");
  return { ...actual, layer: Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory) };
});

const first = ProjectId.make("project-a");
const second = ProjectId.make("project-b");

function Shelf(props: {
  readonly projectIds: ReadonlyArray<ProjectId>;
  readonly expanded?: boolean;
}) {
  const shelf = useOlderSettledShelf({
    projectIds: props.projectIds,
    expanded: props.expanded ?? true,
    visibleCount: 0,
  });
  return (
    <>
      <output>{shelf.pages}</output>
      <button type="button" onClick={() => shelf.grow(1)}>
        Grow
      </button>
    </>
  );
}

describe("useOlderSettledShelf", () => {
  it("keeps requested pages when the scope's projects reorder", async () => {
    await using screen = await render(
      <Shelf projectIds={[first, second]} />,
      // A bare hook host; nothing here links or navigates.
      { router: false },
    );
    await userEvent.click(screen.getByRole("button", { name: "Grow" }));
    await expect.element(screen.getByRole("status")).toHaveTextContent("1");

    // Loading a page can reorder the sidebar's projects; the shelf must not drop its pages.
    await screen.rerender(<Shelf projectIds={[second, first]} />);
    await expect.element(screen.getByRole("status")).toHaveTextContent("1");

    await screen.rerender(<Shelf projectIds={[first]} />);
    await expect.element(screen.getByRole("status")).toHaveTextContent("0");
    await userEvent.click(screen.getByRole("button", { name: "Grow" }));
    await expect.element(screen.getByRole("status")).toHaveTextContent("1");
    await screen.rerender(<Shelf projectIds={[first]} expanded={false} />);
    await expect.element(screen.getByRole("status")).toHaveTextContent("0");
  });
});
