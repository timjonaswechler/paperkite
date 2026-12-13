import { useGT } from "gt-react";
import { Star } from "lucide-react";
import { cn } from "../../../lib/utils";
import {
  inSection,
  projectPlacement,
  sentences,
  type Draft,
  type Entry,
  type Section,
} from "./example";

import sample from "./lea-berger.json";
import styles from "./page.module.css";

function Position({ entry, draft }: { entry: Entry; draft: Draft }) {
  const full = draft.layout === "projects";
  const lines = sentences(draft, entry);
  const related =
    entry.id === "nordlicht" && projectPlacement(draft) === "attach"
      ? draft.profile.find((item) => item.id === "portal")
      : undefined;
  return (
    <div className="break-inside-avoid">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h4 className="font-semibold">{entry.title}</h4>
        <span className={cn(styles.date, "tabular-nums")}>{entry.date}</span>
      </div>
      {entry.detail && <div className={cn(styles.subtitle, "font-medium")}>{entry.detail}</div>}
      {full && entry.kind === "work" && lines.length > 0 ? (
        <ul className="list-disc">
          {lines.map((line) => (
            <li key={line.id}>{line.text}</li>
          ))}
        </ul>
      ) : lines.length > 0 ? (
        <p>{lines.map((line) => line.text).join(" ")}</p>
      ) : null}
      {related && (
        <p>
          <strong>{related.title}</strong>
          {" · "}
          {sentences(draft, related)
            .map((line) => line.text)
            .join(" ")}
        </p>
      )}
    </div>
  );
}

function Block({ section, draft }: { section: Section; draft: Draft }) {
  const gt = useGT();
  const items = inSection(draft, section).filter((entry) => draft.selected.includes(entry.id));
  if (!items.length) return null;
  const skills = items.map((entry) => [entry.title, entry.detail].filter(Boolean).join(" "));
  return (
    <section className="break-inside-avoid">
      <h3 className="font-bold tracking-widest uppercase">{sample.headings[section]}</h3>
      {section === "skills" ? (
        <p>{skills.join("  ·  ")}</p>
      ) : section === "language" ? (
        <div className={styles.languages}>
          {items.map((entry) => (
            <div key={entry.id}>
              {entry.title} <strong>{entry.detail}</strong>
            </div>
          ))}
        </div>
      ) : section === "tool" ? (
        <div className={styles.tools}>
          {items.map((entry) => (
            <div key={entry.id}>
              <div>{entry.title}</div>
              <span
                className={cn(styles.level, "flex")}
                role="img"
                aria-label={gt("{level} out of 5", { level: entry.level ?? 0 })}
              >
                {[1, 2, 3, 4, 5].map((level) => (
                  <Star
                    key={level}
                    aria-hidden="true"
                    size="1em"
                    className={level <= (entry.level ?? 0) ? "fill-current" : undefined}
                  />
                ))}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className={styles.positions}>
          {items.map((entry) => (
            <Position entry={entry} key={entry.id} draft={draft} />
          ))}
        </div>
      )}
    </section>
  );
}

export function ExamplePage({ draft }: { draft: Draft }) {
  const gt = useGT();
  const full = draft.layout === "projects";
  const sidebar = draft.profile.some(
    (item) =>
      (item.kind === "tool" || item.kind === "language") && draft.selected.includes(item.id),
  );
  return (
    <div className="@container/paper mx-auto w-full max-w-3xl print:max-w-none">
      <article
        lang="de"
        aria-label={gt("Example CV")}
        data-layout={draft.layout}
        className={cn(
          styles.example,
          "flex flex-col wrap-anywhere shadow-md select-text print:shadow-none",
        )}
      >
        <header>
          <h2 className={cn("tracking-tight", full ? "font-semibold" : "font-serif")}>
            {sample.name}
          </h2>
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <span className="font-medium">{sample.role}</span>
            <span>{sample.contact}</span>
          </div>
        </header>
        <div className={cn(styles.body, "flex")}>
          <div className="min-w-0 flex-1">
            {full && <Block section="project" draft={draft} />}
            <Block section="work" draft={draft} />
            <Block section="education" draft={draft} />
            {!full && <Block section="skills" draft={draft} />}
          </div>
          {full && sidebar && (
            <div className={styles.sidebar}>
              <Block section="tool" draft={draft} />
              <Block section="language" draft={draft} />
            </div>
          )}
        </div>
      </article>
    </div>
  );
}
