import { useGT } from "gt-react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Textarea } from "../../../components/ui/textarea";
import { DocumentList } from "../DocumentList";
import { type Draft, type Entry } from "./example";

export type Controls = { draft: Draft; change: (next: Draft) => void };

function ProfileEntry({ entry, draft, change }: Controls & { entry: Entry }) {
  const gt = useGT();
  const update = (patch: Partial<Entry>) =>
    change({
      ...draft,
      profile: draft.profile.map((item) => (item.id === entry.id ? { ...entry, ...patch } : item)),
    });
  const fields = { title: gt("Name"), detail: gt("Description"), date: gt("Period") };
  const lines = entry.lines ?? [];
  return (
    <div className="space-y-3 border-t bg-muted/30 p-3 text-sm">
      {(["title", "detail", "date"] as const).map((key) =>
        entry[key] === undefined ? null : (
          <label key={key} className="grid gap-1">
            <span className="text-xs text-muted-foreground">{fields[key]}</span>
            <Input
              size="sm"
              value={entry[key]}
              onChange={(event) => update({ [key]: event.currentTarget.value })}
            />
          </label>
        ),
      )}
      {entry.level !== undefined && (
        <label className="grid gap-1">
          <span className="text-xs text-muted-foreground">{gt("Rating (0–5)")}</span>
          <Input
            size="sm"
            type="number"
            min={0}
            max={5}
            value={entry.level}
            onChange={(event) => {
              const level = Number(event.currentTarget.value);
              if (Number.isInteger(level) && level >= 0 && level <= 5) update({ level });
            }}
          />
        </label>
      )}
      {lines.map((line, index) => (
        <label className="grid gap-1.5" key={line.id}>
          <span className="text-xs text-muted-foreground">
            {gt("Statement {number}", { number: index + 1 })}
          </span>
          <Textarea
            size="sm"
            value={line.text}
            onChange={(event) =>
              update({ lines: lines.with(index, { ...line, text: event.currentTarget.value }) })
            }
          />
          {draft.wording[line.id] !== undefined && (
            <span className="text-xs text-muted-foreground">
              {gt("This application uses its own wording.")}
            </span>
          )}
        </label>
      ))}
    </div>
  );
}

export function SampleProfile({ draft, change }: Controls) {
  const gt = useGT();
  const [open, setOpen] = useState<string>();
  const labels = {
    work: gt("Work experience"),
    project: gt("Projects"),
    education: gt("Education"),
    tool: gt("Tools"),
    language: gt("Languages"),
  };
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <p className="text-sm text-muted-foreground">
        {gt("Edit the shared entries for both layouts.")}
      </p>
      {(["work", "project", "education", "tool", "language"] as const).map((kind) => (
        <section key={kind} className="space-y-2">
          <h3 className="text-sm font-medium">{labels[kind]}</h3>
          <DocumentList label={labels[kind]} empty={false} message="">
            {draft.profile
              .filter((item) => item.kind === kind)
              .map((entry) => {
                const expanded = open === entry.id;
                const title = entry.title.trim() || gt("Untitled");
                return (
                  <li key={entry.id}>
                    <div className="flex items-center gap-2 px-3 py-2">
                      <span className="min-w-0 flex-1 truncate text-sm">{title}</span>
                      <span className="text-xs text-muted-foreground">{entry.date}</span>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={gt("Edit") + " · " + title}
                        aria-expanded={expanded}
                        onClick={() => setOpen(expanded ? undefined : entry.id)}
                      >
                        {expanded ? <ChevronUp /> : <ChevronDown />}
                      </Button>
                    </div>
                    {expanded && <ProfileEntry entry={entry} draft={draft} change={change} />}
                  </li>
                );
              })}
          </DocumentList>
        </section>
      ))}
    </div>
  );
}
