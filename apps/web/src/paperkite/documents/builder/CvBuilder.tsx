import { useGT } from "gt-react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  FileText,
  Info,
  Printer,
  RotateCcw,
} from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { WorkspacePageHeader } from "../../../components/WorkspacePageHeader";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Checkbox } from "../../../components/ui/checkbox";
import { SidebarInset } from "../../../components/ui/sidebar";
import { cn } from "../../../lib/utils";
import { DocumentList } from "../DocumentList";
import { EntryEditor, type Controls } from "./EntryEditor";
import { ExamplePage } from "./ExamplePage";
import {
  initialDraft,
  inSection,
  layouts,
  move,
  projectPlacement,
  toggle,
  type Draft,
  type Section,
} from "./example";

function ProjectChoice({ draft, change }: Controls) {
  const gt = useGT();
  const placement = projectPlacement(draft);
  const employer = draft.profile.find((item) => item.id === "nordlicht")?.title;
  if (placement === "excluded" || placement === "section") return null;
  const attached = gt("Show under {employer}", { employer });
  return (
    <div className="grid gap-2 border-t bg-muted/30 p-3 text-sm">
      <p role="status" className="flex items-start gap-2">
        {placement === "ask" ? (
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        ) : (
          <Check className="mt-0.5 size-4 shrink-0 text-success-foreground" />
        )}
        {placement === "skip"
          ? gt("Selected, but omitted in Compact.")
          : placement === "attach"
            ? gt("Included under {employer}.", { employer })
            : draft.selected.includes("nordlicht")
              ? gt("Compact has no project section.")
              : gt("Select {employer} to include this project in Compact.", { employer })}
      </p>
      <div className="flex flex-wrap gap-1">
        {placement !== "attach" && draft.selected.includes("nordlicht") && (
          <Button
            size="sm-multiline"
            variant="outline"
            onClick={() => change({ ...draft, compactProject: "attach" })}
          >
            {attached}
          </Button>
        )}
        {placement !== "skip" && (
          <Button
            size="sm-multiline"
            variant="ghost"
            onClick={() => change({ ...draft, compactProject: "skip" })}
          >
            {gt("Omit only here")}
          </Button>
        )}
        {placement === "skip" && !draft.selected.includes("nordlicht") && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => change({ ...draft, compactProject: "ask" })}
          >
            {gt("Undo")}
          </Button>
        )}
      </div>
    </div>
  );
}

function EntryGroup({
  section,
  profile,
  draft,
  change,
}: Controls & { section: Section; profile: boolean }) {
  const gt = useGT();
  const [open, setOpen] = useState<string>();
  const labels = {
    work: gt("Work experience"),
    education: gt("Education"),
    skills: gt("Skills", { $context: "professional skills on a CV" }),
    project: gt("Projects"),
    tool: gt("Tools"),
    language: gt("Languages"),
  };
  const rows = profile
    ? draft.profile.filter((entry) => entry.kind === section)
    : inSection(draft, section);
  const selected = rows.filter((entry) => draft.selected.includes(entry.id));
  const title = labels[section];
  return (
    <section className="space-y-2">
      <h3 className="flex items-center justify-between text-sm font-medium">
        {title}
        {!profile && (
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            {selected.length} / {rows.length}
          </span>
        )}
      </h3>
      <DocumentList label={title} empty={false} message="">
        {rows.map((entry) => {
          const index = selected.indexOf(entry);
          const expanded = open === entry.id;
          const name = entry.title.trim() || gt("Untitled");
          const editable = profile || !!entry.lines;
          const custom = entry.lines?.some((line) => draft.wording[line.id] !== undefined);
          return (
            <li key={entry.id}>
              <div className="flex min-h-11 items-center gap-2 px-2.5 py-1.5">
                <label className="flex min-w-0 flex-1 items-center gap-2.5 text-sm">
                  {!profile && (
                    <Checkbox
                      checked={index >= 0}
                      aria-label={name}
                      onCheckedChange={() =>
                        change({ ...draft, selected: toggle(draft.selected, entry.id) })
                      }
                    />
                  )}
                  <span className={cn("min-w-0", !profile && index < 0 && "text-muted-foreground")}>
                    <span className="block truncate">{name}</span>
                    {entry.date && (
                      <span className="block text-xs text-muted-foreground">{entry.date}</span>
                    )}
                    {custom && !profile && (
                      <span className="block text-xs text-primary">{gt("Custom wording")}</span>
                    )}
                  </span>
                </label>
                {!profile && index >= 0 && selected.length > 1 && (
                  <>
                    <Button
                      variant="ghost-muted"
                      size="icon-sm"
                      aria-label={gt("Move up") + " · " + name}
                      disabled={index === 0}
                      onClick={() => change(move(draft, section, entry.id, -1))}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost-muted"
                      size="icon-sm"
                      aria-label={gt("Move down") + " · " + name}
                      disabled={index === selected.length - 1}
                      onClick={() => change(move(draft, section, entry.id, 1))}
                    >
                      <ArrowDown />
                    </Button>
                  </>
                )}
                {editable && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={gt("Edit") + " · " + name}
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? undefined : entry.id)}
                  >
                    {expanded ? <ChevronUp /> : <ChevronDown />}
                  </Button>
                )}
              </div>
              {expanded && editable && (
                <EntryEditor entry={entry} profile={profile} draft={draft} change={change} />
              )}
              {!profile && entry.kind === "project" && (
                <ProjectChoice draft={draft} change={change} />
              )}
            </li>
          );
        })}
      </DocumentList>
    </section>
  );
}

export function CvBuilder() {
  const gt = useGT();
  const [draft, change] = useState<Draft>(initialDraft);
  const [profile, setProfile] = useState(false);
  const [preview, setPreview] = useState(false);
  const compact = draft.layout === "compact";
  const sections: readonly Section[] = profile
    ? ["work", "project", "education", "tool", "language"]
    : compact
      ? ["project", ...layouts.compact]
      : layouts.projects;
  const printReady =
    projectPlacement(draft) !== "ask" &&
    draft.selected.length > 0 &&
    draft.profile.some(
      (item) =>
        draft.selected.includes(item.id) &&
        !(item.kind === "project" && projectPlacement(draft) === "skip"),
    );
  const page = <ExamplePage draft={draft} />;
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader>
        <h1 className="min-w-0 truncate text-sm font-medium">{gt("CV builder")}</h1>
        <Badge variant="secondary">{gt("Prototype")}</Badge>
        <div className="ms-auto flex items-center gap-1">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt("Reset example")}
            title={gt("Reset example")}
            onClick={() => {
              change(initialDraft);
              setProfile(false);
              setPreview(false);
            }}
          >
            <RotateCcw />
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!printReady}
            aria-label={gt("Print CV")}
            onClick={() => window.print()}
          >
            <Printer />
            <span className="hidden sm:inline">{gt("Print CV")}</span>
          </Button>
        </div>
      </WorkspacePageHeader>
      <div className="@container/builder flex min-h-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-y px-3 py-2 @min-[52rem]/builder:px-5">
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant={compact ? "secondary" : "ghost"}
              aria-pressed={compact}
              onClick={() => change({ ...draft, layout: "compact" })}
            >
              <FileText />
              {gt("Compact")}
            </Button>
            <Button
              size="sm"
              variant={compact ? "ghost" : "secondary"}
              aria-pressed={!compact}
              onClick={() => change({ ...draft, layout: "projects" })}
            >
              <Columns2 />
              {gt("Project focus")}
            </Button>
          </div>
          <div className="@min-[52rem]/builder:hidden">
            <Button size="sm" variant="outline" onClick={() => setPreview(!preview)}>
              {preview ? gt("Edit") : gt("Preview")}
            </Button>
          </div>
          <span className="hidden text-xs text-muted-foreground @min-[52rem]/builder:inline">
            {gt("Sample data only. Changes last until you leave this page.")}
          </span>
        </div>
        <div className="flex min-h-0 flex-1">
          <div
            className={cn(
              "w-full shrink-0 overflow-y-auto p-4 @min-[52rem]/builder:block @min-[52rem]/builder:w-[22rem] @min-[52rem]/builder:border-e",
              preview && "hidden",
            )}
          >
            <div className="mb-4 flex flex-wrap gap-1">
              <Button
                size="sm"
                variant={profile ? "ghost" : "default"}
                aria-pressed={!profile}
                onClick={() => setProfile(false)}
              >
                {gt("Application")}
              </Button>
              <Button
                size="sm"
                variant={profile ? "default" : "ghost"}
                aria-pressed={profile}
                onClick={() => setProfile(true)}
              >
                {gt("Sample profile")}
              </Button>
            </div>
            <p className="mb-4 text-sm text-muted-foreground">
              {profile
                ? gt("Edit the shared entries for both layouts.")
                : gt("Choose entries for this application. Each layout remembers its own order.")}
            </p>
            <div key={String(profile)} className="space-y-5">
              {sections.map((section) => (
                <EntryGroup
                  key={section}
                  section={section}
                  profile={profile}
                  draft={draft}
                  change={change}
                />
              ))}
            </div>
            <p className="mt-4 text-xs text-muted-foreground @min-[52rem]/builder:hidden">
              {gt("Sample data only. Changes last until you leave this page.")}
            </p>
          </div>
          <div
            className={cn(
              "min-w-0 flex-1 overflow-y-auto bg-muted/55 p-3 @min-[52rem]/builder:block @min-[52rem]/builder:p-6",
              !preview && "hidden",
            )}
          >
            {page}
          </div>
        </div>
      </div>
      {printReady &&
        createPortal(
          <div data-example-print="" className="hidden print:block">
            {page}
          </div>,
          document.body,
        )}
    </SidebarInset>
  );
}
