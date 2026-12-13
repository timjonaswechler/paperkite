import { expect, it } from "vite-plus/test";
import {
  initialDraft,
  inSection,
  move,
  canPrint,
  editStatement,
  statements,
  sentences,
  toggle,
  type Draft,
} from "./example";

it("uses the project sentence in the compact paragraph and a separate selection in project focus", () => {
  const work = inSection(initialDraft, "work")[0]!;
  const portal = statements(initialDraft, work).find((line) => line.id === "signup")!;
  expect(portal.included).toBe(true);
  const compact = editStatement(initialDraft, work, portal, "New text", true);
  expect(sentences(compact, work).map((line) => line.id)).not.toContain("signup");
  const projects: Draft = { ...compact, layout: "projects" };
  const entry = inSection(projects, "project")[0]!;
  expect(sentences(projects, entry)).toEqual([{ id: "signup", text: "New text" }]);
  expect(statements(projects, work).map((line) => line.id)).not.toContain("signup");
  const hidden = editStatement(projects, entry, statements(projects, entry)[0]!, "New text", true);
  expect(hidden.selected).not.toContain("portal");
  expect(sentences({ ...hidden, layout: "compact", omittedLines: [] }, work).at(-1)?.text).toBe(
    "New text",
  );
});

it("does not print an orphan project or restore a deselected employer", () => {
  const draft: Draft = { ...initialDraft, selected: ["portal"] };
  expect(canPrint(draft)).toBe(false);
  expect(canPrint({ ...draft, layout: "projects" })).toBe(true);
  const withoutEmployer = { ...initialDraft, selected: toggle(initialDraft.selected, "nordlicht") };
  expect(canPrint(withoutEmployer)).toBe(true);
  expect(withoutEmployer.selected).not.toContain("nordlicht");
});

it("keeps the order per layout across split and combined sections and keeps wording by statement", () => {
  const draft = move(initialDraft, "skills", "english", -1);
  const projects: Draft = { ...draft, layout: "projects", wording: { interviews: "My wording" } };
  expect(inSection(draft, "skills").map((entry) => entry.id)).toEqual([
    "figma",
    "english",
    "excel",
    "french",
  ]);
  expect(inSection(projects, "tool").map((entry) => entry.id)).toEqual(["figma", "excel"]);
  const reordered = move(projects, "work", "nordlicht", 1);
  expect(inSection(reordered, "work")[0]?.id).toBe("hafen");
  const restored = { ...reordered, layout: "compact" as const };
  const first = inSection(restored, "work")[0]!;
  expect(first.id).toBe("nordlicht");
  expect(sentences(restored, first).map((line) => line.id)).toEqual([
    "interviews",
    "prototypes",
    "signup",
  ]);
  expect(sentences(restored, first)[0]?.text).toBe("My wording");
  expect(first.lines?.[0]?.text).not.toBe("My wording");
  expect(restored.selected).not.toContain("westend");
});
