import { expect, it } from "vite-plus/test";
import { cvRows, entrySummary, type EntrySection } from "./cvEntry";

it("summarizes imported CV lines and plain text without exposing background notes", () => {
  expect(entrySummary("experience", "2024\nWriter\nStudio\nEvents")).toEqual({
    title: "Writer",
    detail: "Studio · 2024",
  });
  expect(entrySummary("education", "2022\nM.Sc.\n\n1,3\nTU Berlin")).toEqual({
    title: "M.Sc.",
    detail: "TU Berlin · 2022",
  });
  expect(entrySummary("skills", "Languages: German: C2, English: C1")).toEqual({
    title: "Languages",
    detail: "German: C2, English: C1",
  });
  expect(entrySummary("experience", "Independent artist")).toEqual({
    title: "Independent artist",
    detail: "",
  });
});

it("keeps the original category and index when finding and sorting identical entries", () => {
  const data = {
    experience: ["Studio 10", "Studio 2", { id: "x", text: "Studio 2", note: "Übersee" }],
    education: ["College"],
    skills: [],
  };
  const labels = { experience: "Work", education: "Education", skills: "Skills" };
  const rows = (section: EntrySection) => data[section];
  const view = {
    section: "all" as const,
    locale: "de",
    query: "",
    notesOnly: false,
    alphabetical: true,
  };
  expect(cvRows(rows, labels, view).map(({ section, index }) => [section, index])).toEqual([
    ["education", 0],
    ["experience", 1],
    ["experience", 2],
    ["experience", 0],
  ]);
  expect(cvRows(rows, labels, { ...view, query: "ubersee" })).toMatchObject([{ index: 2 }]);
  expect(cvRows(rows, labels, { ...view, notesOnly: true })).toMatchObject([{ index: 2 }]);
  expect(cvRows(rows, labels, { ...view, section: "education", notesOnly: true })).toEqual([]);
  expect(data.experience[0]).toBe("Studio 10");
});
