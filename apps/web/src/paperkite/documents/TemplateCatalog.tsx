import { useDiscardGuard } from "./useDiscardGuard";
import type {
  DocumentKind,
  DocumentRequest,
  DocumentResult,
  ImportSummary,
  Template,
} from "@paperkite/contracts/documents";
import { useGT, useLocale } from "gt-react";
import {
  ArrowDownAZ,
  CalendarDays,
  Check,
  Download,
  Ellipsis,
  Eye,
  History,
  Pencil,
  PenLine,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogPopup,
  DialogPanel,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { Menu, MenuTrigger, MenuPopup, MenuItem, MenuSeparator } from "../../components/ui/menu";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { normalizeSearchText } from "../../lib/utils";
import { Pdf, PdfDownload, useDocumentActions } from "./Controls";
import {
  DocumentFilter,
  DocumentList,
  DocumentListRow,
  DocumentSearch,
  DocumentSort,
} from "./DocumentList";
import { Baseline, Details, downloadOriginal, useVersionLabel } from "./TemplateVersions";

type Catalog = Extract<DocumentResult, { type: "imports" }>;
type Choice = Catalog["templates"][number];
type Action =
  | { type: "preview" | "rename" | "download"; item: Choice }
  | { type: "delete"; item: Choice | ImportSummary };
function formatName(item: Choice | ImportSummary) {
  return item.format === "zip" || item.format === "tex" ? "LaTeX" : item.format.toUpperCase();
}

export function TemplateCatalog({
  kind,
  catalog,
  disabled,
  onResume,
  onVersions,
  onRefresh,
}: {
  kind: DocumentKind;
  catalog: Catalog;
  disabled: boolean;
  onResume: (id: string) => void;
  onVersions: (item: Template) => void;
  onRefresh: () => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const narrow = useMediaQuery("max-sm");
  const label = useVersionLabel();
  const [query, search] = useState("");
  const [filter, setFilter] = useState<"all" | "DOCX" | "ODT" | "LaTeX">("all");
  const [order, sort] = useState<"recent" | "name" | "selected">("recent");
  const [drafts, onlyDrafts] = useState(false);
  const [action, show] = useState<Action | null>(null);
  const { guard, confirmation } = useDiscardGuard();
  const [name, rename] = useState("");
  const { busy, run, error, setError } = useDocumentActions();
  const title = kind === "cv" ? gt("CV") : gt("Cover letter");
  const formats = { all: gt("All formats"), DOCX: "DOCX", ODT: "ODT", LaTeX: "LaTeX" };
  const sorts = { recent: gt("Last modified"), name: gt("Name"), selected: gt("Default first") };
  const needle = normalizeSearchText(query);
  const selected = catalog.selectedId ?? null;
  const all = [...catalog.templates, ...catalog.items];
  const matches = all.filter(
    (item) =>
      (!drafts || "revision" in item) &&
      (filter === "all" || filter === formatName(item)) &&
      normalizeSearchText(
        [
          item.name,
          item.format,
          formatName(item),
          "revision" in item ? gt("Draft") : label(item),
        ].join(" "),
      ).includes(needle),
  );
  matches.sort((a, b) => {
    if (order === "name") return a.name.localeCompare(b.name, locale);
    if (order === "selected" && (a.id === selected || b.id === selected))
      return Number(b.id === selected) - Number(a.id === selected);
    return (b.changedAt ?? 0) - (a.changedAt ?? 0);
  });
  const mutate = async (request: DocumentRequest) => {
    const response = await run(request);
    if (response.type === "saved") {
      show(null);
      onRefresh();
    }
  };
  const choose = (id: string | null) =>
    void mutate({ action: "selectTemplate", kind, id, previous: selected });
  const close = () => {
    show(null);
    setError("");
  };
  const requestClose = () => guard(action?.type === "rename" && name !== action.item.name, close);
  const alert = error && (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  );
  const controls = (item: Choice | ImportSummary) => {
    const selectedHere = selected === item.id;
    const remove = () => show({ type: "delete", item });
    if ("revision" in item)
      return (
        <>
          <Button
            size="sm"
            variant="outline"
            aria-label={gt("Resume {name}", { name: item.name || gt("Draft") })}
            onClick={() => onResume(item.id)}
          >
            <PenLine />
            {gt("Resume")}
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={gt("Delete draft") + " · " + item.name}
            onClick={remove}
          >
            <Trash2 />
          </Button>
        </>
      );
    return (
      <>
        <Button size="sm" variant="outline" onClick={() => show({ type: "preview", item })}>
          <Eye />
          {gt("Preview")}
        </Button>
        <Button
          size="sm"
          variant={selectedHere ? "secondary" : "outline"}
          disabled={selectedHere}
          onClick={() => choose(item.id)}
        >
          {selectedHere && <Check />}
          {selectedHere ? gt("Default") : gt("Set as default")}
        </Button>
        <Menu>
          <MenuTrigger
            render={<Button size="icon-sm" variant="outline" />}
            aria-label={gt("More actions") + " · " + item.name}
          >
            <Ellipsis />
          </MenuTrigger>
          <MenuPopup align="end" width="content">
            <MenuItem onClick={() => onVersions(item)}>
              <History />
              {gt("Versions")}
            </MenuItem>
            <MenuItem
              onClick={() => {
                rename(item.name);
                show({ type: "rename", item });
              }}
            >
              <Pencil />
              {gt("Rename")}
            </MenuItem>
            <MenuItem onClick={() => show({ type: "download", item })}>
              <Download />
              {gt("Download")}
            </MenuItem>
            {selectedHere && (
              <MenuItem onClick={() => choose(null)}>{gt("Clear default")}</MenuItem>
            )}
            <MenuSeparator />
            <MenuItem disabled={selectedHere} onClick={remove}>
              <Trash2 />
              {gt("Delete")}
            </MenuItem>
          </MenuPopup>
        </Menu>
      </>
    );
  };
  return (
    <>
      <fieldset disabled={disabled || busy} className="min-w-0 space-y-2">
        <div className="flex min-w-0 gap-2">
          <DocumentSearch
            label={gt("Search templates") + " · " + title}
            placeholder={narrow ? gt("Search") : gt("Search templates")}
            value={query}
            onChange={search}
          />
          <DocumentFilter
            label={gt("File format") + " · " + title}
            labels={formats}
            value={filter}
            onChange={setFilter}
          />
          <DocumentSort
            listLabel={title}
            filterLabel={gt("Drafts only")}
            checked={drafts}
            onCheckedChange={onlyDrafts}
            labels={sorts}
            value={order}
            onChange={sort}
            icons={{ name: ArrowDownAZ, recent: CalendarDays, selected: Check }}
          />
        </div>
        {(needle || filter !== "all" || drafts) && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {[
              filter !== "all" && filter,
              drafts && gt("Drafts only"),
              matches.length + " / " + all.length,
            ]
              .filter(Boolean)
              .join(" · ")}
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                search("");
                setFilter("all");
                onlyDrafts(false);
              }}
            >
              {gt("Clear filters")}
            </Button>
          </div>
        )}
        <DocumentList
          label={title}
          empty={!matches.length}
          message={all.length ? gt("No matching entries") : gt("No templates yet")}
        >
          {matches.map((item) => (
            <DocumentListRow
              key={item.id}
              summary={
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-medium wrap-anywhere">
                      {item.name || gt("Draft")}
                    </span>
                    <Badge variant="outline">{formatName(item)}</Badge>
                    {"revision" in item && <Badge variant="outline">{gt("Draft")}</Badge>}
                  </div>
                  <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                    {"pageCount" in item && !!item.pageCount && (
                      <span>
                        {gt("{count, plural, one {# page} other {# pages}}", {
                          count: item.pageCount,
                        })}
                      </span>
                    )}
                    <span>
                      {"version" in item
                        ? gt("Version {version}", { version: item.version })
                        : gt("Import in progress")}
                    </span>
                    {!!item.bytes && (
                      <span>{Math.ceil(item.bytes / 1024).toLocaleString(locale)} KiB</span>
                    )}
                  </p>
                </div>
              }
              actions={controls(item)}
            />
          ))}
        </DocumentList>
        {!action && alert}
      </fieldset>
      {action && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) requestClose();
          }}
        >
          <DialogPopup className={action.type === "preview" ? "max-w-4xl" : ""}>
            <DialogHeader>
              <DialogTitle>
                {action.type === "delete"
                  ? gt("Delete {name}?", { name: action.item.name || gt("Draft") })
                  : action.type === "rename"
                    ? gt("Rename")
                    : action.type === "download"
                      ? gt("Download")
                      : gt("Preview")}
              </DialogTitle>
              <DialogDescription>
                {"version" in action.item ? label(action.item) : gt("Draft")}
              </DialogDescription>
            </DialogHeader>
            <DialogPanel>
              {action.type === "rename" && (
                <Input
                  aria-label={gt("Template name")}
                  value={name}
                  onChange={(e) => rename(e.currentTarget.value)}
                  maxLength={120}
                />
              )}
              {action.type === "delete" && (
                <p className="text-sm">{gt("The original file will also be deleted.")}</p>
              )}
              {action.type === "download" && (
                <div className="divide-y divide-border/60 rounded-lg border border-border/60 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                    {action.item.format.toUpperCase()}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void downloadOriginal(action.item, label(action.item), run)}
                    >
                      <Download />
                      {gt("Download original")}
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                    {gt("Review PDF")}
                    <Details id={action.item.id}>
                      {(data) => (
                        <Baseline base={data}>
                          {(pdf) => (
                            <PdfDownload data={pdf} filename={label(data.template) + ".pdf"} />
                          )}
                        </Baseline>
                      )}
                    </Details>
                  </div>
                </div>
              )}
              {action.type === "preview" && (
                <Details id={action.item.id}>
                  {(data) => (
                    <Baseline base={data}>
                      {(pdf) => (
                        <Pdf
                          data={pdf}
                          title={label(data.template)}
                          filename={label(data.template) + ".pdf"}
                        />
                      )}
                    </Baseline>
                  )}
                </Details>
              )}
              {alert}
            </DialogPanel>
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={requestClose}>
                {action.type === "delete" || action.type === "rename" ? gt("Cancel") : gt("Close")}
              </Button>
              {action.type === "preview" && action.item.id !== selected && (
                <Button disabled={busy} onClick={() => choose(action.item.id)}>
                  {gt("Set as default")}
                </Button>
              )}
              {action.type === "rename" && (
                <Button
                  disabled={busy || !name.trim()}
                  onClick={() =>
                    void mutate({
                      action: "renameTemplate",
                      id: action.item.id,
                      previous: action.item.name,
                      name: name.trim(),
                    })
                  }
                >
                  {gt("Save")}
                </Button>
              )}
              {action.type === "delete" && (
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={() =>
                    void mutate(
                      "revision" in action.item
                        ? {
                            action: "discardImport",
                            id: action.item.id,
                            revision: action.item.revision,
                          }
                        : {
                            action: "deleteTemplate",
                            id: action.item.id,
                            previous: action.item.name,
                          },
                    )
                  }
                >
                  {gt("Delete")}
                </Button>
              )}
            </DialogFooter>
            {confirmation}
          </DialogPopup>
        </Dialog>
      )}
    </>
  );
}
