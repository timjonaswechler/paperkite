import sample from "./lea-berger.json";

// Fictional German CV content. This exercise never opens a saved profile or application.
export type Layout = "compact" | "projects";
type Kind = "work" | "education" | "project" | "tool" | "language";
export type Entry = {
  id: string;
  kind: Kind;
  title: string;
  detail?: string;
  date?: string;
  level?: number;
  lines?: readonly { id: string; text: string }[];
};

const example: readonly Entry[] = [
  ...sample.entries.work.map((entry) => ({ ...entry, kind: "work" as const })),
  ...sample.entries.project.map((entry) => ({ ...entry, kind: "project" as const })),
  ...sample.entries.education.map((entry) => ({ ...entry, kind: "education" as const })),
  ...sample.entries.tool.map((entry) => ({ ...entry, kind: "tool" as const })),
  ...sample.entries.language.map((entry) => ({ ...entry, kind: "language" as const })),
];

export type Draft = {
  layout: Layout;
  profile: readonly Entry[];
  selected: readonly string[];
  omittedLines: readonly string[];
  wording: Readonly<Record<string, string>>;
  order: Record<Layout, readonly string[]>;
  compactProject: "ask" | "attach" | "skip";
};

const ids = example.map((entry) => entry.id);
export const initialDraft: Draft = {
  layout: "compact",
  profile: example,
  selected: ids.filter((id) => id !== "westend" && id !== "french"),
  omittedLines: ["mentoring"],
  wording: {},
  order: { compact: ids, projects: ids },
  compactProject: "ask",
};

export const layouts = {
  compact: ["work", "education", "skills"],
  projects: ["project", "work", "education", "tool", "language"],
} as const;
export type Section = (typeof layouts)[Layout][number];

export function inSection(draft: Draft, section: Section) {
  return draft.order[draft.layout].flatMap((id) => {
    const entry = draft.profile.find((item) => item.id === id);
    if (!entry) return [];
    const matches =
      section === "skills"
        ? entry.kind === "tool" || entry.kind === "language"
        : entry.kind === section;
    return matches ? [entry] : [];
  });
}

export function projectPlacement(draft: Draft) {
  if (!draft.selected.includes("portal")) return "excluded";
  if (draft.layout === "projects") return "section";
  if (draft.compactProject === "attach" && !draft.selected.includes("nordlicht")) return "ask";
  return draft.compactProject;
}

export function toggle(values: readonly string[], id: string) {
  return values.includes(id) ? values.filter((value) => value !== id) : [...values, id];
}

export function move(draft: Draft, section: Section, id: string, delta: -1 | 1) {
  const entries = inSection(draft, section).filter((entry) => draft.selected.includes(entry.id));
  const index = entries.findIndex((entry) => entry.id === id);
  const target = entries[index + delta];
  if (index < 0 || !target) return draft;
  const order = draft.order[draft.layout].map((key) =>
    key === id ? target.id : key === target.id ? id : key,
  );
  return { ...draft, order: { ...draft.order, [draft.layout]: order } };
}

export function sentences(draft: Draft, entry: Entry) {
  return (entry.lines ?? [])
    .filter((line) => !draft.omittedLines.includes(line.id))
    .map((line) => ({
      id: line.id,
      text: draft.wording[line.id] ?? line.text,
    }));
}
