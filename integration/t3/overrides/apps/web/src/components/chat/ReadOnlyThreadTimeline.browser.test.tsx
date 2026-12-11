import "~/index.css";
import { Component, type ReactNode } from "react";
import { EnvironmentId, OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { renderWithNetwork as render } from "../../../test/w02NetworkRender";
import { makeStreamingTimelineFixture, makeThreadProjectionFixture } from "../../test-fixtures";
import { threadCommands } from "../../state/threads";
import { ReadOnlyThreadTimeline } from "./ReadOnlyThreadTimeline";

class ProjectionBoundary extends Component<
  {
    children: ReactNode;
    onError: (error: Error) => void;
  },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error) {
    this.props.onError(error);
  }
  override render() {
    return this.state.failed ? <p role="alert">Unsupported projection</p> : this.props.children;
  }
}

const decodeNativeProjection = Schema.decodeUnknownSync(
  Schema.toType(OrchestrationV2ThreadProjection),
);

function projection(context?: unknown) {
  const visibleTurnItems = makeStreamingTimelineFixture()
    .visibleTurnItems.slice(0, 3)
    .map((row) => ({
      ...row,
      item:
        row.item.type === "command_execution"
          ? { ...row.item, deferredWork: { cursor: "earlier-work", itemCount: 1, lastOrdinal: 2 } }
          : row.item.type === "user_message" && context
            ? { ...row.item, context }
            : row.item,
    }));
  return decodeNativeProjection({
    ...makeThreadProjectionFixture(),
    turnItems: visibleTurnItems.map(({ item }) => item),
    visibleTurnItems,
  });
}

it("expands passive work without treating its display key as server resource ownership", async () => {
  const data = projection();
  const attachmentUrls = new Map<string, string>();
  const detail = vi.fn(() => Atom.make(AsyncResult.initial()));
  using load = vi.spyOn(threadCommands.loadEarlierHistory, "run");
  const onFileOpen = vi.fn();
  const onImageExpand = vi.fn();
  await using screen = await render(
    <div className="flex h-150 flex-col">
      <ReadOnlyThreadTimeline
        threadKey="thread:real-looking-display-key"
        projection={data}
        historyControls={undefined}
        turnItemSource={{ detail }}
        attachmentUrls={() => attachmentUrls}
        onImageExpand={onImageExpand}
        onFileOpen={onFileOpen}
        renderHtmlRender={() => null}
      >
        {() => <p>Read only</p>}
      </ReadOnlyThreadTimeline>
    </div>,
  );
  await expect.element(screen.getByText("Inspect", { exact: true })).toBeVisible();
  const work = screen.getByRole("button", { name: /^Worked for/ });
  await expect.element(work).toBeVisible();
  await work.click();
  await expect.element(work).toHaveAttribute("aria-expanded", "true");
  await expect
    .element(screen.getByRole("button", { name: "vp test, tool call failed" }))
    .toBeVisible();
  expect(load).not.toHaveBeenCalled();
  expect(onFileOpen).not.toHaveBeenCalled();
  expect(onImageExpand).not.toHaveBeenCalled();
  await expect
    .element(screen.getByRole("button", { name: /Edit from here|Fork|Reply|Approve/ }))
    .not.toBeInTheDocument();
});

it.each(["environment", "thread"] as const)(
  "rejects a native %s record instead of dropping its foreign ownership at the product renderer",
  async (kind) => {
    const data = projection({
      version: 1,
      records: [
        {
          version: 1,
          kind,
          contextId: "foreign-record",
          label: "Foreign resource",
          environmentId: EnvironmentId.make("foreign-native-source"),
          ...(kind === "thread" ? { threadId: "foreign-thread", title: "Foreign thread" } : {}),
        },
      ],
    });
    const onError = vi.fn();
    const detail = vi.fn(() => Atom.make(AsyncResult.initial()));
    const renderFooter = vi.fn(() => null);
    using load = vi.spyOn(threadCommands.loadEarlierHistory, "run");
    await using screen = await render(
      <ProjectionBoundary onError={onError}>
        <ReadOnlyThreadTimeline
          threadKey="thread:real-looking-display-key"
          projection={data}
          historyControls={undefined}
          turnItemSource={{ detail }}
          attachmentUrls={() => new Map()}
          onImageExpand={() => {}}
          onFileOpen={() => {}}
          renderHtmlRender={() => null}
          renderFooter={renderFooter}
        >
          {() => null}
        </ReadOnlyThreadTimeline>
      </ProjectionBoundary>,
    );
    await expect.element(screen.getByRole("alert")).toHaveTextContent("Unsupported projection");
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    expect(detail).not.toHaveBeenCalled();
    expect(renderFooter).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  },
);
