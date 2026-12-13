import { ProjectId } from "@t3tools/contracts";
import type { ProjectRef } from "@t3tools/contracts/single-server";
import { projectRef } from "@t3tools/client-runtime/single-server/references";
import { expect, it, vi } from "vite-plus/test";
import { useState } from "react";

import { isolatedDrafts } from "../../../test/isolatedDrafts";
import { renderWithNetwork as render } from "../../../test/w02NetworkRender";
import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";

const reads = vi.hoisted(() => ({ projects: vi.fn(() => []) }));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  readProjects: reads.projects,
  readThreadShell: () => null,
  readThreadShells: () => [],
}));
vi.mock(import("../../state/server"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  return { ...(await original()), serverConfigAtom: Atom.make(null) };
});
vi.mock(import("../../state/olderSettledShelf"), async (original) => ({
  ...(await original()),
  readUnloadedThreadCount: () => 0,
}));

function Harness({ project }: { readonly project: ProjectRef }) {
  const open = useNewThreadHandler();
  const [result, setResult] = useState("");
  return (
    <>
      <button
        onClick={async () =>
          setResult(String((await open(project, { envMode: "local" })) !== null))
        }
      >
        Open draft
      </button>
      <output aria-label="Open result">{result}</output>
    </>
  );
}

function setup(name: string) {
  reads.projects.mockClear();
  const project = projectRef(ProjectId.make(name));
  const id = DraftId.make(name);
  useComposerDraftStore.getState().setProjectDraftThreadId(project, id, { envMode: "local" });
  useComposerDraftStore.getState().setPrompt(id, "Keep this unsent draft");
  return { id, project, before: useComposerDraftStore.getState() };
}

it("opens a current-server draft without retargeting or rewriting earlier unsent content", async () => {
  using _drafts = isolatedDrafts();
  const { id, project, before } = setup("current-draft");
  const saved = before.getDraftSession(id);
  await using screen = await render(<Harness project={project} />);
  await screen.getByRole("button", { name: "Open draft" }).click();
  await expect
    .element(screen.getByRole("status", { name: "Open result" }))
    .toHaveTextContent("true");
  expect(useComposerDraftStore.getState().getDraftSession(id)).toBe(saved);
  expect(useComposerDraftStore.getState().getComposerDraft(id)?.prompt).toBe(
    "Keep this unsent draft",
  );
  expect(saved?.projectId).toBe("current-draft");
});

it("refuses a qualified saved draft without deleting it or navigating", async () => {
  using _drafts = isolatedDrafts();
  const { id, project, before } = setup("foreign-saved-draft");
  const owner = before.getDraftSession(id);
  const saved = before.getDraftSessionByLogicalProjectKey(project.projectId)!;
  const qualified = {
    ...saved,
    environmentId: "retired-server",
    loadBalancedEnvironmentId: "stale-choice",
  };
  using _saved = vi.spyOn(before, "getDraftSessionByLogicalProjectKey").mockReturnValue(qualified);
  using writes = vi.spyOn(before, "setLogicalProjectDraftThreadId");
  await using screen = await render(<Harness project={project} />);
  await screen.getByRole("button", { name: "Open draft" }).click();
  await expect
    .element(screen.getByRole("status", { name: "Open result" }))
    .toHaveTextContent("false");
  expect(useComposerDraftStore.getState()).toBe(before);
  expect(before.getDraftSession(id)).toBe(owner);
  expect(before.getComposerDraft(id)?.prompt).toBe("Keep this unsent draft");
  expect(writes).not.toHaveBeenCalled();
  expect(screen.router?.state.location.pathname).toBe("/");
});

it("refuses a qualified project before reading current projects or writing a draft", async () => {
  using _drafts = isolatedDrafts();
  const { project, before } = setup("foreign-project");
  const qualified = { ...project, environmentId: "retired-server" };
  using writes = vi.spyOn(before, "setLogicalProjectDraftThreadId");
  await using screen = await render(<Harness project={qualified} />);
  await screen.getByRole("button", { name: "Open draft" }).click();
  await expect
    .element(screen.getByRole("status", { name: "Open result" }))
    .toHaveTextContent("false");
  expect(reads.projects).not.toHaveBeenCalled();
  expect(writes).not.toHaveBeenCalled();
  expect(useComposerDraftStore.getState()).toBe(before);
  expect(screen.router?.state.location.pathname).toBe("/");
});
