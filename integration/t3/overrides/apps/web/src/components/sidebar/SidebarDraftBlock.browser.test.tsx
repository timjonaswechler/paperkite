import { projectRef, threadKey, threadRef } from "@t3tools/client-runtime/single-server/references";
import { MessageId, ProjectId, ThreadId } from "@t3tools/contracts/single-server";
import { Profiler } from "react";
import { expect, it, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";
import { formatAssistantCitationForComposer } from "../../composer-logic";
import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { SidebarDraftBlock, useSidebarDrafts } from "./SidebarDraftBlock";

const NO_TERMINAL_LABELS: ReadonlyMap<string, string> = new Map();

function DraftBlock(props: {
  routeDraftId?: string | null;
  terminalLabels?: ReadonlyMap<string, string>;
}) {
  const routeDraftId = props.routeDraftId ?? null;
  const terminalLabels = props.terminalLabels ?? NO_TERMINAL_LABELS;
  const { draftIds, routeDraftComposer } = useSidebarDrafts(null, routeDraftId, terminalLabels);
  return (
    <SidebarDraftBlock
      draftIds={draftIds}
      routeDraftComposer={routeDraftComposer}
      terminalLabels={terminalLabels}
      jumpLabelByDraftId={null}
      projectByKey={new Map()}
      projectDisplayNameByKey={new Map()}
      routeDraftId={routeDraftId}
      onNavigateToDraft={vi.fn()}
      onDraftContextMenu={vi.fn()}
    />
  );
}

it("keeps draft previews current through edits, promotion and removal", async () => {
  const initial = useComposerDraftStore.getState();
  const project = projectRef(ProjectId.make("draft-preview-project"));
  const draftId = DraftId.make("draft-preview");
  const nextDraftId = DraftId.make("next-draft-preview");
  const threadId = ThreadId.make("draft-preview-thread");
  const otherComposer = threadRef(ThreadId.make("other"));
  const clearOwnedDrafts = () => {
    initial.clearDraftThread(draftId);
    initial.clearDraftThread(nextDraftId);
    initial.clearDraftThread(otherComposer);
  };
  clearOwnedDrafts();
  using _drafts = { [Symbol.dispose]: clearOwnedDrafts };
  const onRender = vi.fn();
  await using screen = await render(
    <Profiler id="draft-block" onRender={onRender}>
      <ul>
        <DraftBlock />
      </ul>
    </Profiler>,
  );
  const row = screen.getByTestId("sidebar-draft-row");
  await expect.element(row).not.toBeInTheDocument();

  await act(() => {
    initial.setProjectDraftThreadId(project, draftId, { threadId });
    initial.setPrompt(draftId, "First draft preview");
  });
  await expect.element(row).toHaveAccessibleName("First draft preview, Unsent draft");

  const rendersBeforeOtherComposer = onRender.mock.calls.length;
  await act(() => initial.setPrompt(otherComposer, "Other composer"));
  expect(onRender).toHaveBeenCalledTimes(rendersBeforeOtherComposer);
  await act(() => initial.setPrompt(draftId, "Updated draft preview"));
  await expect.element(row).toHaveAccessibleName("Updated draft preview, Unsent draft");

  const quote = "Cache the parsed config per worktree.";
  const citation = formatAssistantCitationForComposer({
    version: 2,
    threadId: ThreadId.make("source-thread"),
    messageId: MessageId.make("source-message"),
    text: quote,
    start: 0,
    end: quote.length,
    prefix: "",
    suffix: "",
  });
  await act(() => initial.setPrompt(draftId, `${citation}Why per worktree?`));
  await expect.element(row).toHaveAccessibleName(`${quote} Why per worktree?, Unsent draft`);

  await act(() => initial.markDraftThreadPromoting(draftId));
  await expect.element(row).not.toBeInTheDocument();
  await act(() => initial.clearDraftThread(draftId));

  await act(() => {
    initial.setProjectDraftThreadId(project, nextDraftId, { threadId: ThreadId.make("next") });
    initial.setPrompt(nextDraftId, "Next draft preview");
  });
  await expect.element(row).toHaveAccessibleName("Next draft preview, Unsent draft");
  await act(() => initial.clearDraftThread(nextDraftId));
  await expect.element(row).not.toBeInTheDocument();
});

it("lists empty drafts by terminal label while their terminal exists, active or not", async () => {
  const initial = useComposerDraftStore.getState();
  const terminalDraftId = DraftId.make("draft-with-terminal");
  const idleDraftId = DraftId.make("draft-without-terminal");
  const terminalThreadRef = threadRef(ThreadId.make("terminal-thread"));
  const clearOwnedDrafts = () => {
    initial.clearDraftThread(terminalDraftId);
    initial.clearDraftThread(idleDraftId);
  };
  clearOwnedDrafts();
  using _drafts = { [Symbol.dispose]: clearOwnedDrafts };
  initial.setProjectDraftThreadId(projectRef(ProjectId.make("terminal-project")), terminalDraftId, {
    threadId: terminalThreadRef.threadId,
  });
  initial.setProjectDraftThreadId(projectRef(ProjectId.make("idle-project")), idleDraftId, {
    threadId: ThreadId.make("idle-thread"),
  });

  const terminalLabels = new Map([[threadKey(terminalThreadRef), "dev"]]);
  const block = (routeDraftId: string | null) => (
    <ul>
      <DraftBlock routeDraftId={routeDraftId} terminalLabels={terminalLabels} />
    </ul>
  );
  await using screen = await render(block(terminalDraftId));
  const rows = screen.getByTestId("sidebar-draft-row");
  await expect.element(rows).toHaveAccessibleName("dev, Unsent draft");
  expect(rows.elements()).toHaveLength(1);

  await screen.rerender(block(null));
  await expect.element(rows).toHaveAccessibleName("dev, Unsent draft");
  expect(rows.elements()).toHaveLength(1);
});

it("keeps an application terminal out of the draft list without hiding unsent text", async () => {
  const store = useComposerDraftStore.getState();
  const draftId = DraftId.make("application-terminal-draft");
  const thread = threadRef(ThreadId.make("application-terminal-thread"));
  using _draft = { [Symbol.dispose]: () => store.clearDraftThread(draftId) };
  store.setProjectDraftThreadId(projectRef(ProjectId.make("application-example")), draftId, {
    threadId: thread.threadId,
  });
  const terminalLabels = new Map([[threadKey(thread), "Terminal 1"]]);
  await using screen = await render(
    <ul>
      <DraftBlock terminalLabels={terminalLabels} />
    </ul>,
  );
  const row = screen.getByTestId("sidebar-draft-row");
  await expect.element(row).not.toBeInTheDocument();
  await act(() => store.setPrompt(draftId, "Review my CV"));
  await expect.element(row).toHaveAccessibleName("Review my CV, Unsent draft");
});
