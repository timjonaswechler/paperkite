import type { ProfileField } from "@paperkite/contracts/documents";
import { entryText } from "@paperkite/core/Documents";
import { normalizeSearchText } from "../../lib/utils";

export const entrySections = ["experience", "education", "skills"] as const;
export type EntrySection = (typeof entrySections)[number];

export function entrySummary(section: EntrySection, text: string) {
  const lines = text.split(/\r?\n/);
  if (section === "skills") {
    const colon = text.indexOf(":");
    if (colon > 0 && !text.slice(0, colon).includes("\n"))
      return { title: text.slice(0, colon), detail: text.slice(colon + 1).trim() };
  }
  // Imported CV tables use the second line for the job title or qualification.
  if (section !== "skills" && lines.length >= 3 && lines[1]?.trim()) {
    const organization = section === "education" ? lines[4] : lines[2];
    return { title: lines[1], detail: [organization, lines[0]].filter(Boolean).join(" · ") };
  }
  const [title = "", ...rest] = lines.filter((line) => line.trim());
  return { title, detail: rest.join(" · ") };
}

export function cvRows(
  entries: (section: EntrySection) => ProfileField["entries"],
  labels: Record<EntrySection, string>,
  view: {
    section: EntrySection | "all";
    query: string;
    notesOnly: boolean;
    alphabetical: boolean;
    locale: string;
  },
) {
  const needle = normalizeSearchText(view.query);
  const rows = entrySections.flatMap((section) => {
    if (view.section !== "all" && view.section !== section) return [];
    return entries(section).flatMap((entry, index) => {
      const note = typeof entry === "string" ? "" : entry.note;
      if (view.notesOnly && !note.trim()) return [];
      const text = entryText(entry);
      if (needle && !normalizeSearchText([labels[section], text, note].join(" ")).includes(needle))
        return [];
      return [{ section, index, entry, note, ...entrySummary(section, text) }];
    });
  });
  if (view.alphabetical) {
    const collator = new Intl.Collator(view.locale, { numeric: true, sensitivity: "base" });
    rows.sort((a, b) => collator.compare(a.title, b.title));
  }
  return rows;
}
