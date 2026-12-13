import { useGT } from "gt-react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Pencil,
  RotateCcw,
} from "lucide-react";
import { Fragment, useRef, useState } from "react";
import { Button } from "../../../components/ui/button";
import { Checkbox } from "../../../components/ui/checkbox";
import { Textarea } from "../../../components/ui/textarea";
import { cn } from "../../../lib/utils";
import type { Controls } from "./EntryEditor";
import {
  editStatement,
  inSection,
  layouts,
  move,
  statements,
  toggle,
  type Entry,
  type Section,
  type Statement,
} from "./example";
import sample from "./lea-berger.json";
import styles from "./page.module.css";

type Editor = Controls & {
  expanded: readonly string[];
  onExpand: (id: string) => void;
  editing: string | null;
  edit: (id: string | null) => void;
};

function focusSentence(field: HTMLTextAreaElement | null) {
  field?.focus();
  field?.select();
}

function SentenceForm({
  line,
  save,
  cancel,
}: {
  line: Statement;
  save: (text: string, flip: boolean) => void;
  cancel: () => void;
}) {
  const gt = useGT();
  const [value, setValue] = useState(line.text);
  const text = value.trim();
  return (
    <form
      className="mt-3 grid gap-2 rounded-lg border border-border bg-muted p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (text) save(text, false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          cancel();
        }
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          event.currentTarget.requestSubmit();
        }
      }}
    >
      <label className="grid gap-2 text-sm font-medium">
        {gt("Sentence for this application")}
        <Textarea
          size="sm"
          rows={2}
          ref={focusSentence}
          value={value}
          onChange={(event) => setValue(event.currentTarget.value)}
        />
      </label>
      <div className="flex flex-wrap items-center justify-end gap-1">
        <div className="me-auto flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" onClick={() => save(text || line.text, true)}>
            {line.included ? <EyeOff /> : <Eye />}
            {line.included ? gt("Hide") : gt("Show")}
          </Button>
          {value !== line.original && (
            <Button size="sm-multiline" variant="ghost" onClick={() => setValue(line.original)}>
              <RotateCcw />
              {gt("Use profile text")}
            </Button>
          )}
        </div>
        <Button size="sm" variant="ghost" onClick={cancel}>
          {gt("Cancel")}
        </Button>
        <Button type="submit" size="sm" disabled={!text}>
          <Check />
          {gt("Apply")}
        </Button>
      </div>
    </form>
  );
}

function Sentence({ line, edit }: { line: Statement; edit: () => void }) {
  const gt = useGT();
  // A button is an atomic box in a paragraph. Keep the text flowing across line breaks.
  return (
    <span
      role="button"
      tabIndex={0}
      data-sentence={line.id}
      onClick={edit}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          edit();
        }
      }}
      className="cursor-text rounded-xs border-b border-primary/25 bg-primary/7 box-decoration-clone px-0.5 -outline-offset-2 hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-ring"
    >
      {line.text || gt("Untitled")}
    </span>
  );
}

function EntrySentences({
  editor: { draft, edit, change },
  lines,
  included,
  open,
  toggleOpen,
  bullets,
}: {
  editor: Editor;
  lines: readonly Statement[];
  included: readonly Statement[];
  open: boolean;
  toggleOpen: () => void;
  bullets: boolean;
}) {
  const gt = useGT();
  if (open) {
    return (
      <div className="ms-2 mt-2 grid gap-0.5 border-s border-primary/30 ps-3 @min-[34rem]/sheet:ps-4">
        {lines.map((line) => (
          <div key={line.id} className="flex items-start gap-2 @min-[34rem]/sheet:gap-3">
            <div className="pt-2">
              <Checkbox
                checked={line.included}
                aria-label={line.text || gt("Untitled")}
                onCheckedChange={() =>
                  change({ ...draft, omittedLines: toggle(draft.omittedLines, line.id) })
                }
              />
            </div>
            <button
              type="button"
              data-sentence={line.id}
              className={cn(
                "min-w-0 flex-1 cursor-text py-1.5 text-start wrap-anywhere hover:underline focus-visible:outline-ring",
                !line.included && "text-muted-foreground",
              )}
              onClick={() => edit(line.id)}
            >
              {line.text || gt("Untitled")}
            </button>
            <Button
              variant="ghost-muted"
              size="icon-sm"
              aria-label={gt("Edit") + " · " + line.text}
              onClick={() => edit(line.id)}
            >
              <Pencil />
            </Button>
          </div>
        ))}
      </div>
    );
  }
  if (included.length === 0) {
    return (
      <div className="mt-2 ms-7">
        <Button size="sm" variant="outline" onClick={toggleOpen}>
          {gt("Choose sentences")}
        </Button>
      </div>
    );
  }
  const statementButton = (line: Statement) => <Sentence line={line} edit={() => edit(line.id)} />;
  if (bullets) {
    return (
      <ul className="mt-2 list-disc ps-6 leading-7 @min-[34rem]/sheet:ms-7">
        {included.map((line) => (
          <li key={line.id}>{statementButton(line)}</li>
        ))}
      </ul>
    );
  }
  return (
    <p className="mt-2 leading-7 @min-[34rem]/sheet:ms-7">
      {included.map((line, i) => (
        <Fragment key={line.id}>
          {i > 0 && " "}
          {statementButton(line)}
        </Fragment>
      ))}
    </p>
  );
}

function EntryRow({
  entry,
  section,
  index,
  count,
  editor,
}: {
  entry: Entry;
  section: Section;
  index: number;
  count: number;
  editor: Editor;
}) {
  const gt = useGT();
  const { draft, change, editing, edit, expanded, onExpand } = editor;
  const selected = index >= 0;
  const name = entry.title.trim() || gt("Untitled");
  const lines = statements(draft, entry);
  const included = lines.filter((line) => line.included);
  const active = lines.find((line) => line.id === editing);
  const open = expanded.includes(entry.id);
  const work = entry.kind === "work";
  const reorder = selected && count > 1;
  const toggleOpen = () => onExpand(entry.id);
  const row = useRef<HTMLLIElement>(null);
  function closeEditor() {
    edit(null);
    // The form replaces the sentence. Return focus once React mounts the text or its visibility control.
    requestAnimationFrame(() => {
      const target =
        row.current?.querySelector<HTMLElement>(`[data-sentence="${active?.id}"]`) ??
        row.current?.querySelector<HTMLElement>("[aria-expanded]") ??
        row.current?.querySelector<HTMLElement>("[role=checkbox]");
      target?.focus({ preventScroll: true });
    });
  }
  return (
    <li
      ref={row}
      className={cn("min-w-0", lines.length ? "py-3.5" : "py-2")}
      inert={editing !== null && !active}
    >
      <div className="flex items-center gap-1.5 @min-[34rem]/sheet:gap-4" inert={!!active}>
        <label
          className={cn(
            "flex min-w-0 flex-1 cursor-pointer items-center gap-2 @min-[34rem]/sheet:gap-3",
            !selected && "text-muted-foreground",
          )}
        >
          <Checkbox
            checked={selected}
            aria-label={name}
            onCheckedChange={() => change({ ...draft, selected: toggle(draft.selected, entry.id) })}
          />
          <span className="min-w-0 wrap-anywhere">
            <span
              className={cn(
                "block",
                selected && "font-semibold",
                work && "@min-[34rem]/sheet:text-base",
              )}
            >
              {name}
            </span>
            {entry.detail && (
              <span className="block text-xs text-muted-foreground">{entry.detail}</span>
            )}
            {entry.date && (
              <span className="block text-xs text-muted-foreground @min-[34rem]/sheet:hidden">
                {entry.date}
              </span>
            )}
          </span>
        </label>
        {entry.date && (
          <span className="hidden text-sm text-muted-foreground tabular-nums @min-[34rem]/sheet:inline">
            {entry.date}
          </span>
        )}
        {section === "tool" && (
          <span className="text-xs text-muted-foreground">
            {gt("{level} out of 5", { level: entry.level ?? 0 })}
          </span>
        )}
        {(reorder || work) && (
          <span className="flex w-14 shrink-0 justify-around">
            {reorder && (
              <>
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  aria-label={gt("Move up") + " · " + name}
                  disabled={index === 0}
                  onClick={() => change(move(draft, section, entry.id, -1))}
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost-muted"
                  size="icon-xs"
                  aria-label={gt("Move down") + " · " + name}
                  disabled={index === count - 1}
                  onClick={() => change(move(draft, section, entry.id, 1))}
                >
                  <ArrowDown />
                </Button>
              </>
            )}
          </span>
        )}
        {work && (
          <div className="flex w-[4.25rem] shrink-0 justify-end @min-[34rem]/sheet:w-32">
            {selected && (
              <Button
                size="sm"
                variant={open ? "secondary" : "outline"}
                aria-expanded={open}
                aria-label={(open ? gt("Show text") : gt("Choose sentences")) + " · " + name}
                onClick={toggleOpen}
              >
                <span className="text-xs tabular-nums @min-[34rem]/sheet:hidden">
                  {included.length} / {lines.length}
                </span>
                <span className="hidden text-xs tabular-nums @min-[34rem]/sheet:inline">
                  {gt(
                    "{count, plural, one {{shown} / {count} sentence} other {{shown} / {count} sentences}}",
                    { shown: included.length, count: lines.length },
                  )}
                </span>
                {open ? <ChevronUp /> : <ChevronDown />}
              </Button>
            )}
          </div>
        )}
      </div>
      {selected && active ? (
        <SentenceForm
          key={active.id}
          line={active}
          cancel={closeEditor}
          save={(value, flip) => {
            change(editStatement(draft, entry, active, value, flip));
            if (!flip && open && active.included) toggleOpen();
            closeEditor();
          }}
        />
      ) : selected && lines.length > 0 ? (
        <EntrySentences
          editor={editor}
          lines={lines}
          included={included}
          open={open}
          toggleOpen={toggleOpen}
          bullets={draft.layout === "projects" && work}
        />
      ) : null}
    </li>
  );
}

export function CvEditor(editor: Editor) {
  const { draft } = editor;
  const gt = useGT();
  const full = draft.layout === "projects";
  return (
    <div className="mx-auto w-full max-w-[62rem]">
      <article
        lang="de"
        aria-label={gt("Example CV")}
        data-layout={draft.layout}
        className={cn(
          styles.canvas,
          "@container/sheet rounded-lg border border-border bg-background px-3 py-4 text-sm text-foreground shadow-sm scheme-light sm:px-8 sm:py-6",
        )}
      >
        <header
          className={cn(
            "flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t-4 border-(--ink) pt-3",
            full && "bg-secondary p-4",
          )}
        >
          <h2
            className={cn(
              "text-2xl tracking-tight text-(--ink) @min-[34rem]/sheet:text-3xl",
              full ? "font-semibold" : "font-serif",
            )}
          >
            {sample.name}
          </h2>
          <div className="text-sm wrap-anywhere">
            {sample.role} · {sample.contact}
          </div>
        </header>
        {layouts[draft.layout].map((section) => {
          const items = inSection(draft, section);
          const selected = items.filter((entry) => draft.selected.includes(entry.id));
          return (
            <section key={section} className="mt-5">
              <h3 className="border-b border-border pb-2 text-2xs font-bold tracking-widest text-(--ink) uppercase">
                {sample.headings[section]}
              </h3>
              <ul className="divide-y divide-border/70">
                {items.map((entry) => (
                  <EntryRow
                    key={entry.id}
                    entry={entry}
                    section={section}
                    index={selected.indexOf(entry)}
                    count={selected.length}
                    editor={editor}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </article>
      <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
        <Pencil className="size-3.5 shrink-0" />
        {gt("Click a sentence to edit it. Use the sentence count to choose which ones appear.")}
      </p>
    </div>
  );
}
