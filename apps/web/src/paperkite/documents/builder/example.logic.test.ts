import { expect, it } from "vite-plus/test";
import {
  initialDraft,
  inSection,
  move,
  projectPlacement,
  sentences,
  toggle,
  type Draft,
} from "./example";

it("keeps a layout omission distinct from an application exclusion across switches", () => {
  const compact: Draft = { ...initialDraft, compactProject: "skip" };
  const projects: Draft = { ...compact, layout: "projects" };
  expect(projectPlacement(compact)).toBe("skip");
  expect(projectPlacement(projects)).toBe("section");
  expect(projectPlacement({ ...projects, layout: "compact" })).toBe("skip");
  const selected = toggle(compact.selected, "portal");
  expect(projectPlacement({ ...compact, selected })).toBe("excluded");
  expect(projectPlacement({ ...projects, selected })).toBe("excluded");
});

it("asks again if a remembered placement loses its parent without restoring a deselected job", () => {
  const draft: Draft = { ...initialDraft, compactProject: "attach" };
  expect(projectPlacement(draft)).toBe("attach");
  const selected = toggle(draft.selected, "nordlicht");
  expect(projectPlacement({ ...draft, selected })).toBe("ask");
  expect(projectPlacement({ ...draft, selected, layout: "projects" })).toBe("section");
  expect(selected).not.toContain("nordlicht");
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
  expect(sentences(restored, first).map((line) => line.id)).toEqual(["interviews", "prototypes"]);
  expect(sentences(restored, first)[0]?.text).toBe("My wording");
  expect(first.lines?.[0]?.text).not.toBe("My wording");
  expect(restored.selected).not.toContain("westend");
});
