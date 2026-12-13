import { useGT } from "gt-react";
import { RotateCcw } from "lucide-react";
import { Button } from "../../../components/ui/button";
import { Checkbox } from "../../../components/ui/checkbox";
import { Input } from "../../../components/ui/input";
import { Textarea } from "../../../components/ui/textarea";
import { toggle, type Draft, type Entry } from "./example";

export type Controls = { draft: Draft; change: (next: Draft) => void };

export function EntryEditor({
  entry,
  draft,
  change,
  profile,
}: Controls & { entry: Entry; profile: boolean }) {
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
      {profile &&
        (["title", "detail", "date"] as const).map((key) =>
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
      {profile && entry.level !== undefined && (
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
      {lines.map((line, index) => {
        const omitted = draft.omittedLines.includes(line.id);
        const label = gt("Statement {number}", { number: index + 1 });
        const custom = draft.wording[line.id] !== undefined;
        return (
          <div className="grid gap-1.5" key={line.id}>
            <div className="flex items-center justify-between gap-2">
              {profile ? (
                <span className="text-xs text-muted-foreground">{label}</span>
              ) : (
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={!omitted}
                    onCheckedChange={() =>
                      change({ ...draft, omittedLines: toggle(draft.omittedLines, line.id) })
                    }
                  />
                  {label}
                </label>
              )}
              {!profile && custom && (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    const wording = { ...draft.wording };
                    delete wording[line.id];
                    change({ ...draft, wording });
                  }}
                >
                  <RotateCcw />
                  {gt("Use profile text")}
                </Button>
              )}
            </div>
            <Textarea
              size="sm"
              aria-label={label}
              disabled={!profile && omitted}
              value={profile ? line.text : (draft.wording[line.id] ?? line.text)}
              onChange={(event) => {
                const text = event.currentTarget.value;
                if (profile) update({ lines: lines.with(index, { ...line, text }) });
                else change({ ...draft, wording: { ...draft.wording, [line.id]: text } });
              }}
            />
            {profile && custom && (
              <p className="text-xs text-muted-foreground">
                {gt("This application uses its own wording.")}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
