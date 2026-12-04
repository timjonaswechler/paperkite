import { describe, expect, it } from "vite-plus/test";
import {
  activeWorkflowPaneTab,
  closeWorkflowPaneTab,
  openWorkflowPaneTab,
  readWorkflowPane,
  toggleWorkflowPaneTab,
  type WorkflowPaneState,
} from "./workflowPane.logic";

const artifact = { kind: "artifact", key: "report-412" };
const page = { kind: "page", key: "preview-418" };
const transcript = { thread: "workflow:ab/notes %" };

describe("the pane beside a run", () => {
  it("rejects legacy server-targeted tabs instead of opening their ID on this server", () => {
    expect(
      readWorkflowPane(
        [
          artifact,
          { kind: "artifact" },
          artifact,
          transcript,
          { thread: "foreign", env: "retired" },
          { thread: "invalid", env: 3 },
        ],
        "0",
      ),
    ).toEqual({ pane: [artifact, transcript], tab: 0 });
    expect(readWorkflowPane([artifact, page], 7)).toEqual({ pane: [artifact, page] });
    expect(readWorkflowPane("nope", 0)).toEqual({});
  });

  it("opens a tab once, shows it, and closing one shows the tab beside it", () => {
    let state: WorkflowPaneState = {};
    state = openWorkflowPaneTab(state, artifact);
    state = openWorkflowPaneTab(state, page);
    state = openWorkflowPaneTab(state, transcript);
    expect(state).toEqual({ pane: [artifact, page, transcript] });
    state = openWorkflowPaneTab(state, { ...artifact });
    expect(state).toEqual({ pane: [artifact, page, transcript], tab: 0 });
    state = closeWorkflowPaneTab(state, 0);
    expect(activeWorkflowPaneTab(state)).toEqual(page);
    state = closeWorkflowPaneTab(state, 1);
    expect(state).toEqual({ pane: [page] });
    expect(closeWorkflowPaneTab(state, 0)).toEqual({});
  });

  it("closes the shown tab when toggled and shows another existing tab without duplicating it", () => {
    const open = { pane: [artifact, transcript] };
    expect(toggleWorkflowPaneTab(open, transcript)).toEqual({ pane: [artifact] });
    expect(toggleWorkflowPaneTab(open, artifact)).toEqual({ pane: [artifact, transcript], tab: 0 });
  });
});
