import {
  AttachmentName,
  categories,
  type AttachmentCategory,
  type LibraryAttachment,
} from "@paperkite/contracts/attachments";
import { Base64 } from "effect/encoding";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { useGT, useLocale } from "gt-react";
import {
  ArrowDownAZ,
  CalendarDays,
  Check,
  Copy,
  Download,
  Eye,
  HardDrive,
  Pencil,
  Plus,
  UploadCloud,
} from "lucide-react";
import { useState } from "react";
import { useSearchableSetting } from "../../components/settings/settingsSearch";
import { SettingsPageContainer, SettingsSection } from "../../components/settings/settingsLayout";
import {
  AlertDialog,
  AlertDialogPopup,
  AlertDialogTitle,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogAction,
} from "../../components/ui/alert-dialog";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogPopup,
  DialogTitle,
  DialogDescription,
  DialogPanel,
  DialogFooter,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { DocumentDropZone, DocumentUploadRow } from "./DocumentDropZone";
import {
  DocumentList,
  DocumentListRow,
  DocumentSearch,
  DocumentFilter,
  DocumentSort,
} from "./DocumentList";
import { Select, SelectTrigger, SelectItem, SelectPopup } from "../../components/ui/select";
import { Spinner } from "../../components/ui/spinner";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../../components/ui/tooltip";
import { normalizeSearchText } from "../../lib/utils";
import { AttachmentViewer } from "./AttachmentViewer";
import {
  DeleteFile,
  Summary,
  attachmentAccept,
  UploadFiles,
  useAttachments,
  useCategoryLabels,
  type Controller,
} from "./AttachmentControls";
import { requestAttachment } from "./attachmentApi";

const validName = Schema.is(AttachmentName);

function EditFile({
  file,
  controller,
  close,
}: {
  file: LibraryAttachment;
  controller: Controller;
  close: () => void;
}) {
  const gt = useGT();
  const labels = useCategoryLabels();
  const extension = file.name.slice(file.name.lastIndexOf("."));
  const [base, setBase] = useState(file.name.slice(0, -extension.length));
  const [category, setCategory] = useState(file.category);
  const name = base.trim() + extension;
  const valid = validName(name);
  const [discard, setDiscard] = useState(false);
  const requestClose = () => {
    if (controller.busy) return;
    if (name !== file.name || category !== file.category) setDiscard(true);
    else close();
  };
  const save = async () => {
    if (
      await controller.mutate({
        action: "edit",
        id: file.id,
        revision: file.metadataRevision,
        name,
        category,
      })
    )
      close();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{gt("Edit attachment")}</DialogTitle>
          <DialogDescription>
            {gt("The new name also appears in applications that use this file.")}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <label className="block space-y-1.5 text-sm font-medium">
            <span>{gt("File name")}</span>
            <div className="flex items-center gap-2">
              <Input
                className="min-w-0 flex-1"
                aria-label={gt("File name")}
                value={base}
                maxLength={240 - extension.length}
                aria-invalid={!valid}
                onChange={(event) => setBase(event.currentTarget.value)}
              />
              <span className="text-muted-foreground">{extension}</span>
            </div>
          </label>
          {!valid && (
            <p role="alert" className="text-sm text-destructive">
              {gt("Enter a file name without slashes.")}
            </p>
          )}
          <div className="space-y-1.5 text-sm font-medium">
            <span>{gt("Category")}</span>
            <Select
              value={category}
              onValueChange={(value) => {
                if (value) setCategory(value);
              }}
            >
              <SelectTrigger aria-label={gt("Category")}>{labels[category]}</SelectTrigger>
              <SelectPopup>
                {categories.map((key) => (
                  <SelectItem key={key} value={key}>
                    {labels[key]}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
          {controller.error && (
            <p role="alert" className="text-sm text-destructive">
              {controller.error}
            </p>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={controller.busy} onClick={requestClose}>
            {gt("Cancel")}
          </Button>
          <Button
            disabled={
              !valid || controller.busy || (name === file.name && category === file.category)
            }
            onClick={() => void save()}
          >
            {gt("Save changes")}
          </Button>
        </DialogFooter>
        <AlertDialog open={discard} onOpenChange={setDiscard}>
          <AlertDialogPopup>
            <AlertDialogHeader>
              <AlertDialogTitle>{gt("Discard changes to this attachment?")}</AlertDialogTitle>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogAction variant="outline" onClick={() => setDiscard(false)}>
                {gt("Keep editing")}
              </AlertDialogAction>
              <Button variant="destructive" onClick={close}>
                {gt("Discard changes")}
              </Button>
            </AlertDialogFooter>
          </AlertDialogPopup>
        </AlertDialog>
      </DialogPopup>
    </Dialog>
  );
}

function DownloadFile({ file }: { file: LibraryAttachment }) {
  const gt = useGT();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const download = async () => {
    setFailed(false);
    setLoading(true);
    const result = await requestAttachment({
      action: "read",
      id: file.id,
      applicationId: null,
      pages: "",
    });
    setLoading(false);
    const bytes = result.type === "file" ? Base64.decode(result.data) : null;
    if (!bytes || Result.isFailure(bytes)) {
      setFailed(true);
      return;
    }
    const url = URL.createObjectURL(
      new Blob([new Uint8Array(bytes.success)], { type: "application/octet-stream" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={gt("Download original")}
              disabled={loading}
              onClick={() => void download()}
            />
          }
        >
          {loading ? <Spinner /> : <Download />}
        </TooltipTrigger>
        <TooltipPopup>
          {gt("Save a copy on this device. The original stays on the server.")}
        </TooltipPopup>
      </Tooltip>
      {failed && (
        <p className="text-xs text-destructive" role="alert">
          {gt("Could not load this attachment.")}
        </p>
      )}
    </>
  );
}

type Sort = "recent" | "name" | "size" | "uses";
type Category = AttachmentCategory | "all";

function Library({
  controller,
  applicationId,
}: {
  controller: Controller;
  applicationId: string | null;
}) {
  const gt = useGT();
  const locale = useLocale();
  const { busy, notice, state, mutate } = controller;
  const [view, setView] = useState<LibraryAttachment>();
  const [edit, setEdit] = useState<LibraryAttachment>();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category>("all");
  const [sort, setSort] = useState<Sort>("recent");
  const [limited, setLimited] = useState(false);
  const selected = new Set(state?.selection.map((f) => f.id));
  const labels = { all: gt("All categories"), ...useCategoryLabels() };
  const sortLabels: Record<Sort, string> = {
    recent: gt("Newest first"),
    name: gt("Name"),
    size: gt("Largest first"),
    uses: gt("Most used"),
  };
  const needle = normalizeSearchText(query);
  const files =
    state?.library.filter(
      (file) =>
        (category === "all" || category === file.category) &&
        (!limited || (applicationId ? selected.has(file.id) : file.usageCount === 0)) &&
        (!needle || normalizeSearchText(file.name + " " + labels[file.category]).includes(needle)),
    ) ?? [];
  if (sort === "name") {
    const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
    files.sort((a, b) => collator.compare(a.name, b.name));
  }
  if (sort === "size") files.sort((a, b) => b.size - a.size);
  if (sort === "uses") files.sort((a, b) => b.usageCount - a.usageCount);
  const reset = () => {
    setQuery("");
    setCategory("all");
    setLimited(false);
  };
  const upload = (incoming: File[]) => {
    if (!state || busy || !incoming.length) return;
    setQuery("");
    setLimited(false);
    setSort("recent");
    void controller.upload(incoming, null, category === "all" ? "other" : category);
  };
  const setting = useSearchableSetting();
  const filterLabel = applicationId ? gt("Selected only") : gt("Unused only");
  const categoryNotice =
    category !== "all" &&
    gt("New files will be added to {category}.", { category: labels[category] });
  const contents = (
    <>
      <div className="space-y-2">
        <div className="flex min-w-0 gap-2">
          <DocumentSearch
            label={gt("Search files")}
            placeholder={gt("Search files")}
            value={query}
            onChange={setQuery}
          />
          <DocumentFilter
            label={gt("Category")}
            labels={labels}
            value={category}
            onChange={setCategory}
          />
          <DocumentSort
            listLabel={gt("Application attachments")}
            icons={{ recent: CalendarDays, name: ArrowDownAZ, size: HardDrive, uses: Copy }}
            labels={sortLabels}
            value={sort}
            onChange={setSort}
            filterLabel={filterLabel}
            checked={limited}
            onCheckedChange={setLimited}
          />
        </div>
        {(limited || category !== "all" || needle) && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>
              {[
                category !== "all" && labels[category],
                limited && filterLabel,
                state && files.length + " / " + state.library.length,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <Button size="xs" variant="ghost" onClick={reset}>
              {gt("Clear filters")}
            </Button>
          </div>
        )}
        {notice}
      </div>
      {state && (
        <DocumentList
          label={gt("Attachment library")}
          empty={files.length === 0}
          message={
            state.library.length ? gt("No matching files") : gt("Your attachment library is empty.")
          }
        >
          {files.map((file) => {
            const added = selected.has(file.id);
            return (
              <DocumentListRow
                key={file.id}
                summary={<Summary file={file} />}
                actions={
                  <>
                    <Button size="sm" variant="outline" onClick={() => setView(file)}>
                      <Eye />
                      {gt("Preview")}
                    </Button>
                    {applicationId ? (
                      <Button
                        variant={added ? "secondary" : "outline"}
                        size="sm"
                        disabled={busy || added}
                        onClick={() =>
                          void mutate({
                            action: "add",
                            id: file.id,
                            applicationId,
                            revision: state.revision,
                          })
                        }
                      >
                        {added ? <Check /> : <Plus />}
                        {added ? gt("Added") : gt("Add")}
                      </Button>
                    ) : (
                      <>
                        <DownloadFile file={file} />
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <Button
                                variant="outline"
                                size="icon-sm"
                                aria-label={gt("Edit attachment")}
                                disabled={busy}
                                onClick={() => {
                                  controller.clear();
                                  setEdit(file);
                                }}
                              />
                            }
                          >
                            <Pencil />
                          </TooltipTrigger>
                          <TooltipPopup>{gt("Edit attachment")}</TooltipPopup>
                        </Tooltip>
                        <DeleteFile
                          file={file}
                          disabled={busy}
                          remove={() =>
                            void mutate({
                              action: "delete",
                              id: file.id,
                              revision: file.metadataRevision,
                            })
                          }
                        />
                      </>
                    )}
                  </>
                }
              />
            );
          })}
        </DocumentList>
      )}
    </>
  );
  return (
    <>
      {applicationId ? (
        <div className="@container/documents space-y-3">
          <DocumentDropZone disabled={busy || !state} onFiles={upload} className="gap-3 p-3">
            <UploadCloud
              className="hidden size-5 shrink-0 text-muted-foreground @min-[29rem]/documents:block"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-auto basis-44 space-y-1">
              <p className="text-sm font-medium">{gt("Drop files here")}</p>
              <p className="text-xs text-muted-foreground">
                {gt("PDF, PNG or JPEG · 10 MiB per file · Up to 100 pages")}
              </p>
              {categoryNotice && <p className="text-xs">{categoryNotice}</p>}
            </div>
            <UploadFiles controller={controller} applicationId={null} onFiles={upload} />
          </DocumentDropZone>
          {contents}
        </div>
      ) : (
        <SettingsSection {...setting("attachment-library")}>
          <DocumentUploadRow
            title={gt("Attachment library")}
            description={gt(
              "Anyone with access to this Paperkite server can open and reuse the files in this library.",
            )}
            status={categoryNotice}
            multiple
            accept={attachmentAccept}
            disabled={busy || !state}
            onFiles={upload}
          >
            {contents}
          </DocumentUploadRow>
        </SettingsSection>
      )}
      {view && <AttachmentViewer file={view} close={() => setView(undefined)} />}
      {edit && <EditFile file={edit} controller={controller} close={() => setEdit(undefined)} />}
    </>
  );
}

export function AttachmentSettingsPanel() {
  const controller = useAttachments(null);
  return (
    <SettingsPageContainer>
      <Library controller={controller} applicationId={null} />
    </SettingsPageContainer>
  );
}

export function LibraryDialog({
  controller,
  applicationId,
  close,
}: {
  controller: Controller;
  applicationId: string;
  close: () => void;
}) {
  const gt = useGT();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !controller.busy) close();
      }}
    >
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{gt("Attachment library")}</DialogTitle>
          <DialogDescription>
            {gt(
              "Anyone with access to this Paperkite server can open and reuse the files in this library.",
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Library controller={controller} applicationId={applicationId} />
        </DialogPanel>
        <DialogFooter>
          <Button disabled={controller.busy} onClick={close}>
            {gt("Done")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
