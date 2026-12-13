import { useGT } from "gt-react";
import {
  Columns2,
  Eye,
  FileText,
  Pencil,
  Printer,
  RotateCcw,
  Undo2,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { WorkspacePageHeader } from "../../../components/WorkspacePageHeader";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { SidebarInset } from "../../../components/ui/sidebar";
import { CvEditor } from "./CvEditor";
import { SampleProfile } from "./EntryEditor";
import { ExamplePage } from "./ExamplePage";
import { canPrint, initialDraft, toggle, type Draft } from "./example";

export function CvBuilder() {
  const gt = useGT();
  const [draft, setDraft] = useState(initialDraft);
  const [history, setHistory] = useState<readonly Draft[]>([]);
  const [profile, setProfile] = useState(false);
  const [preview, setPreview] = useState(false);
  const [expanded, setExpanded] = useState<readonly string[]>(["hafen"]);
  const [editing, edit] = useState<string | null>(null);
  const change = (next: Draft) => {
    setHistory((previous) => [...previous.slice(-29), draft]);
    setDraft(next);
  };
  const previous = history.at(-1);
  const ready = canPrint(draft);
  const compact = draft.layout === "compact";
  const page = <ExamplePage draft={draft} />;
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader>
        <h1 className="min-w-0 truncate text-sm font-medium">{gt("CV builder")}</h1>
        <Badge variant="secondary">{gt("Prototype")}</Badge>
        <div className="ms-auto flex items-center gap-1" inert={editing !== null}>
          <Button
            variant={profile ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={profile}
            aria-label={profile ? gt("Application") : gt("Sample profile")}
            title={profile ? gt("Application") : gt("Sample profile")}
            onClick={() => {
              setProfile(!profile);
              setPreview(false);
            }}
          >
            {profile ? <FileText /> : <UserRound />}
            <span className="hidden sm:inline">
              {profile ? gt("Application") : gt("Sample profile")}
            </span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            aria-label={gt("Print CV")}
            title={gt("Print CV")}
            disabled={!ready}
            onClick={() => window.print()}
          >
            <Printer />
            <span className="hidden sm:inline">{gt("Print CV")}</span>
          </Button>
        </div>
      </WorkspacePageHeader>
      <div className="@container/builder flex min-h-0 flex-1 flex-col">
        <div className="border-y px-2 py-2 @min-[34rem]/builder:px-5" inert={editing !== null}>
          <div className="mx-auto flex max-w-[62rem] flex-wrap items-center justify-between gap-1">
            {profile ? (
              <h2 className="ps-1 text-sm font-medium">{gt("Sample profile")}</h2>
            ) : (
              <div className="flex items-center gap-0.5">
                <Button
                  size="compact"
                  variant={compact ? "secondary" : "ghost"}
                  aria-pressed={compact}
                  onClick={() => setDraft({ ...draft, layout: "compact" })}
                >
                  <FileText className="hidden @min-[30rem]/builder:block" />
                  {gt("Compact")}
                </Button>
                <Button
                  size="compact"
                  variant={compact ? "ghost" : "secondary"}
                  aria-pressed={!compact}
                  onClick={() => setDraft({ ...draft, layout: "projects" })}
                >
                  <Columns2 className="hidden @min-[30rem]/builder:block" />
                  {gt("Project focus")}
                </Button>
              </div>
            )}
            <div className="flex items-center gap-0.5">
              {!preview && (
                <>
                  <Button
                    size="icon-sm"
                    variant="ghost-muted"
                    disabled={!previous}
                    aria-label={gt("Undo")}
                    title={gt("Undo")}
                    onClick={() => {
                      if (previous) {
                        setDraft(previous);
                        setHistory(history.slice(0, -1));
                      }
                    }}
                  >
                    <Undo2 />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={gt("Reset example")}
                    title={gt("Reset example")}
                    onClick={() => {
                      change(initialDraft);
                      setExpanded(["hafen"]);
                      setProfile(false);
                    }}
                  >
                    <RotateCcw />
                  </Button>
                </>
              )}
              <Button
                size="sm"
                variant="outline"
                aria-label={preview ? gt("Edit") : gt("Preview")}
                title={preview ? gt("Edit") : gt("Preview")}
                disabled={!preview && !ready}
                onClick={() => {
                  setProfile(false);
                  setPreview(!preview);
                }}
              >
                {preview ? <Pencil /> : <Eye />}
                <span className="hidden @min-[30rem]/builder:inline">
                  {preview ? gt("Edit") : gt("Preview")}
                </span>
              </Button>
            </div>
          </div>
        </div>
        <div
          key={profile ? "profile" : preview ? "preview" : "edit"}
          className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both bg-muted/40 p-2 @min-[34rem]/builder:p-5"
        >
          {profile ? (
            <SampleProfile draft={draft} change={change} />
          ) : preview ? (
            page
          ) : (
            <CvEditor
              draft={draft}
              change={change}
              expanded={expanded}
              onExpand={(id) => setExpanded(toggle(expanded, id))}
              editing={editing}
              edit={edit}
            />
          )}
          <p className="mx-auto mt-3 max-w-[62rem] pb-2 text-xs text-muted-foreground">
            {gt("Sample data only. Changes last until you leave this page.")}
          </p>
        </div>
      </div>
      {ready &&
        createPortal(
          <div data-example-print="" className="hidden print:block">
            {page}
          </div>,
          document.body,
        )}
    </SidebarInset>
  );
}
