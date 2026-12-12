import {
  maxFileBytes,
  type Attachment,
  type SelectedAttachment,
  type AttachmentRequest,
  type AttachmentResult,
  type AttachmentState,
} from "@paperkite/contracts/attachments";
import { Base64 } from "effect/encoding";
import { useGT } from "gt-react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  FileImage,
  FileText,
  FolderOpen,
  Paperclip,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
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
import { Spinner } from "../../components/ui/spinner";
import { randomUUID } from "../../lib/utils";
import { AttachmentViewer } from "./AttachmentViewer";
import { requestAttachment } from "./attachmentApi";

type Reason = Extract<AttachmentResult, { type: "error" }>["reason"];

function useAttachments(applicationId: string | null) {
  const gt = useGT();
  const [state, setState] = useState<AttachmentState>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const messages: Record<Reason, string> = {
    invalid: gt("Use a valid, unencrypted PDF, PNG or JPEG file."),
    limit: gt("Use up to 10 MiB per file, 100 PDF pages or 24 megapixels per image."),
    duplicate: gt("This file has already been added."),
    inUse: gt("Remove this file from all applications before deleting it."),
    conflict: gt("The attachment list changed. Reload and try again."),
    pages: gt("Check the page numbers and remove duplicates."),
    renderer: gt("Could not process this attachment. Check the document renderer."),
    storage: gt("Could not read or save the document. Please try again."),
    full: gt("An application can include up to 50 attachments."),
  };
  const [query, setQuery] = useState({ action: "list" as const, applicationId });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- load metadata on entry, retry or after a write and cancel stale requests
  useEffect(() => {
    const controller = new AbortController();
    void requestAttachment(query, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.type === "state") setState(result);
      else setError(messages.storage);
      setBusy(false);
    });
    return () => controller.abort();
  }, [query, messages.storage]);
  const reload = (message = "") => {
    setBusy(true);
    setError(message);
    setQuery({ action: "list", applicationId });
  };
  const mutate = async (request: AttachmentRequest) => {
    setBusy(true);
    setError("");
    const result = await requestAttachment(request);
    if (result.type === "error") {
      setError(messages[result.reason]);
      setBusy(false);
      return false;
    }
    reload();
    return true;
  };
  const upload = async (files: File[], scope: string | null) => {
    setBusy(true);
    setError("");
    const errors: string[] = [];
    let revision = state?.revision ?? 0;
    for (const file of files) {
      let reason: Reason | undefined;
      if (file.size > maxFileBytes) reason = "limit";
      else if (!file.size || file.name.length > 240 || !/^.+\.(pdf|png|jpe?g)$/i.test(file.name))
        reason = "invalid";
      else {
        const bytes = await file.arrayBuffer().catch(() => null);
        if (bytes) {
          const result = await requestAttachment({
            action: "upload",
            id: randomUUID(),
            applicationId: scope,
            revision,
            name: file.name,
            data: Base64.encode(new Uint8Array(bytes)),
          });
          if (result.type === "error") reason = result.reason;
          else if (scope) revision++;
        } else reason = "invalid";
      }
      if (reason) errors.push(file.name + " · " + messages[reason]);
    }
    reload(errors.join("\n"));
  };
  const notice = error ? (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
      <p className="min-w-0 flex-1 wrap-anywhere whitespace-pre-line">{error}</p>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => reload()}>
        {gt("Reload")}
      </Button>
    </div>
  ) : busy ? (
    <Spinner />
  ) : null;
  return { state, mutate, reload, notice, upload, busy, error, clear: () => setError("") };
}

type Controller = ReturnType<typeof useAttachments>;

function UploadFiles({
  controller,
  applicationId,
}: {
  controller: Controller;
  applicationId: string | null;
}) {
  const gt = useGT();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        hidden
        ref={ref}
        type="file"
        multiple
        accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) void controller.upload(files, applicationId);
        }}
      />
      <Button
        size="sm-multiline"
        className="max-w-full"
        variant={applicationId ? "outline" : "default"}
        disabled={controller.busy || !controller.state}
        onClick={() => ref.current?.click()}
      >
        <Upload />
        {applicationId ? gt("Upload for this application only") : gt("Upload to library")}
      </Button>
    </>
  );
}

function Summary({ file }: { file: Attachment | SelectedAttachment }) {
  const gt = useGT();
  const Icon = file.format === "pdf" ? FileText : FileImage;
  const size =
    file.size < 1024 * 1024
      ? Math.ceil(file.size / 1024) + " KiB"
      : (file.size / 1024 / 1024).toFixed(1) + " MiB";
  return (
    <div className="flex min-w-28 flex-1 items-center gap-3">
      <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 space-y-0.5">
        <p className="wrap-anywhere text-sm font-medium">{file.name}</p>
        <p className="text-xs wrap-anywhere text-muted-foreground">
          {[
            "pages" in file
              ? file.applicationId
                ? gt("This application only")
                : gt("Library")
              : null,
            file.format === "pdf"
              ? "pages" in file && file.pages
                ? gt("Selected pages · {pages}", { pages: file.pages })
                : gt("{count, plural, one {# page} other {# pages}}", { count: file.pageCount })
              : file.format.toUpperCase(),
            size,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
    </div>
  );
}

function DeleteFile({
  file,
  remove,
  disabled,
}: {
  file: Attachment;
  remove: () => void;
  disabled: boolean;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const title = gt("Delete file");
  return (
    <>
      <Button
        variant="ghost-destructive"
        size="icon-sm"
        title={title}
        aria-label={title}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Trash2 />
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>{gt("Delete {name}?", { name: file.name })}</AlertDialogTitle>
            <AlertDialogDescription>
              {file.applicationId
                ? gt("This file is stored only in this application. Deleting it cannot be undone.")
                : gt("This permanently deletes the original from the library.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {gt("Cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setOpen(false);
                remove();
              }}
            >
              {title}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}

function LibraryDialog({
  controller,
  applicationId,
  close,
}: {
  controller: Controller;
  applicationId: string | null;
  close: () => void;
}) {
  const gt = useGT();
  const { state, busy, notice, mutate } = controller;
  const [view, setView] = useState<Attachment>();
  const [query, setQuery] = useState("");
  const files = state?.library.filter((file) =>
    file.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const selected = new Set(state?.selection.map((f) => f.id));
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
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
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <UploadFiles applicationId={null} controller={controller} />
                {state && state.library.length > 0 && (
                  <Input
                    className="min-w-36 flex-1"
                    type="search"
                    aria-label={gt("Search files")}
                    placeholder={gt("Search files")}
                    value={query}
                    onChange={(event) => setQuery(event.currentTarget.value)}
                  />
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {gt("PDF, PNG or JPEG · 10 MiB per file · Up to 100 pages")}
              </p>
            </div>
            {notice}
            {state &&
              files &&
              (files.length ? (
                <ul className="divide-y border-y">
                  {files.map((file) => {
                    const added = selected.has(file.id);
                    return (
                      <li key={file.id} className="flex flex-wrap items-center gap-2 py-3">
                        <Summary file={file} />
                        <Button
                          size="icon-sm"
                          variant="ghost-muted"
                          aria-label={gt("Preview")}
                          title={gt("Preview")}
                          onClick={() => setView(file)}
                        >
                          <Eye />
                        </Button>
                        {applicationId ? (
                          <Button
                            variant="outline"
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
                          <DeleteFile
                            file={file}
                            disabled={busy}
                            remove={() => void mutate({ action: "delete", id: file.id })}
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  {query ? gt("No matching files") : gt("Your attachment library is empty.")}
                </p>
              ))}
            {view && <AttachmentViewer file={view} close={() => setView(undefined)} />}
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button disabled={busy} onClick={close}>
            {gt("Done")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

function ProfileLibrary({ close }: { close: () => void }) {
  const controller = useAttachments(null);
  return <LibraryDialog controller={controller} applicationId={null} close={close} />;
}

export function ProfileAttachments() {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <FolderOpen />
        {gt("Manage attachments")}
      </Button>
      {open && <ProfileLibrary close={() => setOpen(false)} />}
    </>
  );
}

export function ApplicationAttachments({ applicationId }: { applicationId: string }) {
  const gt = useGT();
  const controller = useAttachments(applicationId);
  const { state, mutate, busy, notice, clear } = controller;
  const [library, setLibrary] = useState(false);
  const [view, setView] = useState<SelectedAttachment>();
  const revision = state?.revision ?? 0;
  return (
    <section className="@container space-y-5">
      <header className="space-y-1">
        <h2 className="text-lg font-medium">{gt("Application attachments")}</h2>
        <p className="text-sm text-muted-foreground">
          {gt("Order and page selection are saved separately for this application.")}
        </p>
      </header>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm-multiline"
            className="max-w-full"
            disabled={busy || !state}
            onClick={() => {
              setLibrary(true);
              controller.reload();
            }}
          >
            <FolderOpen />
            {gt("Choose from library")}
          </Button>
          <UploadFiles controller={controller} applicationId={applicationId} />
        </div>
        <p className="text-xs text-muted-foreground">
          {gt("PDF, PNG or JPEG · 10 MiB per file · Up to 100 pages")}
        </p>
      </div>
      {!library && notice}
      {state &&
        (state.selection.length ? (
          <ol className="divide-y border-y">
            {state.selection.map((file, index) => {
              const target = { applicationId, id: file.id, revision };
              const remove = () => void mutate({ ...target, action: "remove" });
              const preview =
                file.format === "pdf" && file.pageCount > 1
                  ? gt("Preview and select pages")
                  : gt("Preview");
              return (
                <li
                  key={file.id}
                  className="flex flex-col gap-2 py-3 @min-[34rem]:flex-row @min-[34rem]:items-center"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="w-5 shrink-0 text-sm text-muted-foreground tabular-nums">
                      {index + 1}
                    </span>
                    <Summary file={file} />
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1">
                    <Button
                      variant="outline"
                      size="sm-multiline"
                      className="max-w-full"
                      disabled={busy}
                      onClick={() => {
                        clear();
                        setView(file);
                      }}
                    >
                      <Eye />
                      {preview}
                    </Button>
                    <Button
                      variant="ghost-muted"
                      size="icon-sm"
                      title={gt("Move up")}
                      aria-label={gt("Move up")}
                      disabled={busy || !index}
                      onClick={() => void mutate({ ...target, action: "up" })}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost-muted"
                      size="icon-sm"
                      title={gt("Move down")}
                      aria-label={gt("Move down")}
                      disabled={busy || index === state.selection.length - 1}
                      onClick={() => void mutate({ ...target, action: "down" })}
                    >
                      <ArrowDown />
                    </Button>
                    {file.applicationId ? (
                      <DeleteFile file={file} remove={remove} disabled={busy} />
                    ) : (
                      <Button
                        variant="ghost-muted"
                        size="icon-sm"
                        title={gt("Remove from application")}
                        aria-label={gt("Remove from application")}
                        disabled={busy}
                        onClick={remove}
                      >
                        <X />
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">
            <Paperclip className="size-6" />
            {gt("No attachments selected yet.")}
          </div>
        ))}
      {library && (
        <LibraryDialog
          controller={controller}
          applicationId={applicationId}
          close={() => {
            clear();
            setLibrary(false);
          }}
        />
      )}
      {view && (
        <AttachmentViewer
          file={view}
          error={controller.error}
          busy={busy}
          close={() => setView(undefined)}
          save={(pages) =>
            void mutate({ action: "pages", applicationId, id: view.id, revision, pages }).then(
              (ok) => {
                if (ok) setView(undefined);
              },
            )
          }
        />
      )}
    </section>
  );
}
