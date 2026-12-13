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
  ArrowDownUp,
  Check,
  Download,
  Eye,
  FolderOpen,
  ListFilter,
  Pencil,
  Plus,
  Search,
  UploadCloud,
} from "lucide-react";
import { useState } from "react";
import { SettingsPageContainer, SettingsSection } from "../../components/settings/settingsLayout";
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
import { InputGroup, InputGroupAddon, InputGroupInput } from "../../components/ui/input-group";
import {
  Menu,
  MenuTrigger,
  MenuPopup,
  MenuGroup,
  MenuGroupLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuSeparator,
  MenuCheckboxItem,
} from "../../components/ui/menu";
import { Select, SelectTrigger, SelectItem, SelectPopup } from "../../components/ui/select";
import { Spinner } from "../../components/ui/spinner";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../../components/ui/tooltip";
import { normalizeSearchText, cn } from "../../lib/utils";
import { AttachmentViewer } from "./AttachmentViewer";
import {
  DeleteFile,
  Summary,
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
        if (!open && !controller.busy) close();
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
          <Button variant="outline" disabled={controller.busy} onClick={close}>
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
        <TooltipPopup>{gt("Download original")}</TooltipPopup>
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
  const [dragging, setDragging] = useState(false);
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
  const filterLabel = applicationId ? gt("Selected only") : gt("Unused only");
  return (
    <div className="@container/files space-y-3">
      <div
        className={cn(
          "flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-3",
          dragging ? "border-primary bg-primary/5" : "border-border bg-muted/20",
        )}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.stopPropagation();
          event.preventDefault();
          event.dataTransfer.dropEffect = busy ? "none" : "copy";
          setDragging(!busy);
        }}
        onDragLeave={(event) => {
          if (
            !(
              event.relatedTarget instanceof Node &&
              event.currentTarget.contains(event.relatedTarget)
            )
          )
            setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setDragging(false);
          upload(Array.from(event.dataTransfer.files));
        }}
      >
        <UploadCloud
          className="hidden size-5 shrink-0 text-muted-foreground @min-[29rem]/files:block"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-auto basis-44 space-y-1">
          <p className="text-sm font-medium">{gt("Drop files here")}</p>
          <p className="text-xs text-muted-foreground">
            {gt("PDF, PNG or JPEG · 10 MiB per file · Up to 100 pages")}
          </p>
          {category !== "all" && (
            <p className="text-xs">
              {gt("New files will be added to {category}.", { category: labels[category] })}
            </p>
          )}
        </div>
        <UploadFiles controller={controller} applicationId={null} onFiles={upload} />
      </div>
      <div className="flex min-w-0 gap-2">
        <InputGroup className="min-w-0 flex-1">
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label={gt("Search files")}
            placeholder={gt("Search")}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </InputGroup>
        <Menu>
          <MenuTrigger
            render={
              <Button variant={category === "all" ? "outline" : "secondary"} className="max-w-52" />
            }
            aria-label={gt("Category")}
          >
            <ListFilter />
            <span className="hidden truncate @min-[34rem]/files:inline">{labels[category]}</span>
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuGroup>
              <MenuGroupLabel>{gt("Category")}</MenuGroupLabel>
              <MenuRadioGroup
                value={category}
                onValueChange={(value) => setCategory(value as Category)}
              >
                {(["all", ...categories] as const).map((key) => (
                  <MenuRadioItem key={key} value={key} closeOnClick>
                    <span className="flex items-center justify-between gap-3">
                      {labels[key]}
                      <MenuRadioItemIndicator />
                    </span>
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuGroup>
          </MenuPopup>
        </Menu>
        <Menu>
          <MenuTrigger
            render={<Button variant={limited ? "secondary" : "outline"} />}
            aria-label={gt("Sort and filter")}
          >
            <ArrowDownUp />
            <span className="hidden @min-[34rem]/files:inline">{sortLabels[sort]}</span>
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuGroup>
              <MenuGroupLabel>{gt("Sort by")}</MenuGroupLabel>
              <MenuRadioGroup value={sort} onValueChange={(value) => setSort(value as Sort)}>
                {(Object.keys(sortLabels) as Sort[]).map((key) => (
                  <MenuRadioItem key={key} value={key} closeOnClick>
                    <span className="flex items-center justify-between gap-3">
                      {sortLabels[key]}
                      <MenuRadioItemIndicator />
                    </span>
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuGroup>
            <MenuSeparator />
            <MenuCheckboxItem checked={limited} onCheckedChange={setLimited}>
              {filterLabel}
            </MenuCheckboxItem>
          </MenuPopup>
        </Menu>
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
      {state && (
        <div
          className="max-h-96 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border/60"
          role="region"
          aria-label={gt("Attachment library")}
          tabIndex={0}
        >
          {files.length ? (
            <ul className="divide-y divide-border/60">
              {files.map((file) => {
                const added = selected.has(file.id);
                return (
                  <li key={file.id} className="@container/entry px-3 py-3">
                    <div className="flex flex-col gap-2.5 @min-[31rem]/entry:flex-row @min-[31rem]/entry:items-center @min-[31rem]/entry:gap-4">
                      <Summary file={file} />
                      <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5">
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
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">
              {state.library.length
                ? gt("No matching files")
                : gt("Your attachment library is empty.")}
            </p>
          )}
        </div>
      )}
      {view && <AttachmentViewer file={view} close={() => setView(undefined)} />}
      {edit && <EditFile file={edit} controller={controller} close={() => setEdit(undefined)} />}
    </div>
  );
}

export function AttachmentSettingsPanel() {
  const gt = useGT();
  const controller = useAttachments(null);
  return (
    <SettingsPageContainer>
      <SettingsSection
        id="attachment-library"
        title={gt("Attachment library")}
        icon={<FolderOpen className="size-4" />}
        variant="plain"
      >
        <div className="space-y-4 px-3 sm:px-4">
          <p className="text-sm text-muted-foreground">
            {gt("Store certificates and other files here to reuse them across applications.")}
          </p>
          <Library controller={controller} applicationId={null} />
        </div>
      </SettingsSection>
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
            {gt("Store certificates and other files here to reuse them across applications.")}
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
