import "~/index.css";
import { RegistryContext } from "@effect/atom-react";
import { ProjectId, ThreadId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { act } from "../../../test/render";
import { renderWithNetwork as render } from "../../../test/w02NetworkRender";
import ChatMarkdown from "../ChatMarkdown";
import { MarkdownThreadLink } from "./MarkdownThreadLink";

const state = vi.hoisted(() => ({ reply: null as unknown, query: vi.fn() }));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useThreadShell: (() => null) as never,
  useProject: (ref: { projectId: string } | null) =>
    ref?.projectId === "essay-project" ? ({ title: "Essays" } as never) : null,
}));
vi.mock(import("../ProjectFavicon"), () => ({
  ProjectFavicon: () => (
    <span role="img" aria-label="Essays project icon">
      P
    </span>
  ),
}));
vi.mock(import("../ThreadChipHoverCard"), () => ({ ThreadChipHoverCard: () => <span /> }));
vi.mock(import("../contextChipParts"), async (original) => ({
  ...(await original()),
  UnresolvedChip: ({ label }: { label: string }) => <span>{label}</span>,
}));
vi.mock(import("../../state/orchestration"), async (original) => ({
  ...(await original()),
  orchestration: {
    threadLinkMetadata: (input: unknown) => {
      state.query(input);
      return state.reply;
    },
  } as never,
}));

it.each(["older-thread", "older%2Dthread", "thread:raw/value"])(
  "resolves an unloaded thread with its icon and exact raw destination, id=%s",
  async (rawId) => {
    const reply = Atom.make<
      AsyncResult.AsyncResult<
        Record<string, { title: string; projectId: ProjectId | null }>,
        string
      >
    >(AsyncResult.initial());
    state.reply = reply;
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    const threadId = ThreadId.make(rawId);
    await using screen = await render(
      <RegistryContext value={registry}>
        <MarkdownThreadLink link={{ threadId }} label={null} />
      </RegistryContext>,
    );
    await expect
      .element(screen.getByRole("link", { name: "Thread, Thread", exact: true }))
      .toBeVisible();
    await act(() => registry.set(reply, AsyncResult.failure(Cause.fail("offline"))));
    await expect
      .element(screen.getByRole("link", { name: "Thread, Thread", exact: true }))
      .toBeVisible();
    await act(() =>
      registry.set(
        reply,
        AsyncResult.success({
          [threadId]: { title: "Older essay", projectId: ProjectId.make("essay-project") },
        }),
      ),
    );
    const link = screen.getByRole("link", { name: "Thread, Older essay" });
    await expect.element(link).toBeVisible();
    await expect.element(screen.getByRole("img", { name: "Essays project icon" })).toBeVisible();
    await link.click();
    await vi.waitFor(() =>
      expect(screen.router?.state.location.pathname).toBe(
        `/threads/${encodeURIComponent(threadId)}`,
      ),
    );
    await act(() => registry.set(reply, AsyncResult.success({})));
    await expect
      .element(screen.getByText("Thread no longer available", { exact: true }))
      .toBeVisible();
  },
);

it.each(["peer", "saved-vm", "environment:foreign"])(
  "does not reinterpret the historical foreign namespace %s as a local thread",
  async (foreign) => {
    state.query.mockClear();
    const text = `[Historical foreign reference](t3-thread://v2/${encodeURIComponent(foreign)}/older-thread)`;
    await using screen = await render(<ChatMarkdown cwd={undefined} text={text} />);
    await expect
      .element(screen.getByText("Historical foreign reference", { exact: true }))
      .toBeVisible();
    await expect.element(screen.getByRole("link")).not.toBeInTheDocument();
    await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
    expect(state.query).not.toHaveBeenCalled();
    expect(screen.router?.state.location.pathname).toBe("/");
  },
);
