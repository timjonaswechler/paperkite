import {
  maxFileBytes,
  AttachmentName,
  type AttachmentCategory,
  type LibraryAttachment,
  type SelectedAttachment,
  type AttachmentRequest,
  type AttachmentResult,
  type AttachmentState,
} from "@paperkite/contracts/attachments";
import * as Schema from "effect/Schema";
import { Base64 } from "effect/encoding";
import { useGT, useLocale } from "gt-react";
import { FileImage, FileText, Trash2, Upload } from "lucide-react";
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
import { Spinner } from "../../components/ui/spinner";
import { randomUUID } from "../../lib/utils";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../components/ui/tooltip";
import { Badge } from "../../components/ui/badge";
import { requestAttachment } from "./attachmentApi";

const validName = Schema.is(AttachmentName);
type Reason = Extract<AttachmentResult, { type: "error" }>["reason"];

export function useAttachments(applicationId: string | null) {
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
  const upload = async (
    files: File[],
    scope: string | null,
    category: AttachmentCategory = "other",
  ) => {
    setBusy(true);
    setError("");
    const errors: string[] = [];
    let revision = state?.revision ?? 0;
    for (const file of files) {
      let reason: Reason | undefined;
      if (file.size > maxFileBytes) reason = "limit";
      else if (!file.size || !validName(file.name)) reason = "invalid";
      else {
        const bytes = await file.arrayBuffer().catch(() => null);
        if (bytes) {
          const result = await requestAttachment({
            action: "upload",
            id: randomUUID(),
            applicationId: scope,
            revision,
            name: file.name,
            category,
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

export type Controller = ReturnType<typeof useAttachments>;

export function UploadFiles({
  controller,
  applicationId,
  onFiles,
}: {
  onFiles?: (files: File[]) => void;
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
          if (files.length) {
            if (onFiles) onFiles(files);
            else void controller.upload(files, applicationId);
          }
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

export function useCategoryLabels(): Record<AttachmentCategory, string> {
  const gt = useGT();
  return {
    employment: gt("Employment references"),
    education: gt("Degrees"),
    certificate: gt("Certificates"),
    other: gt("Other"),
  };
}

export function Summary({ file }: { file: LibraryAttachment | SelectedAttachment }) {
  const gt = useGT();
  const labels = useCategoryLabels();
  const locale = useLocale();
  const Icon = file.format === "pdf" ? FileText : FileImage;
  const size =
    file.size < 1024 * 1024
      ? Math.ceil(file.size / 1024).toLocaleString(locale) + " KiB"
      : (file.size / 1024 / 1024).toLocaleString(locale, { maximumFractionDigits: 1 }) + " MiB";
  const facts = [];
  if ("pages" in file) facts.push(file.applicationId ? gt("This application only") : gt("Library"));
  if (file.format === "pdf") {
    if ("pages" in file && file.pages)
      facts.push(gt("Selected pages · {pages}", { pages: file.pages }));
    else facts.push(gt("{count, plural, one {# page} other {# pages}}", { count: file.pageCount }));
  } else facts.push(file.format.toUpperCase());
  facts.push(size);
  if ("usageCount" in file)
    facts.push(
      gt(
        "{count, plural, =0 {Not used yet} one {In {count} application} other {In {count} applications}}",
        { count: file.usageCount },
      ),
    );
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="text-sm font-medium wrap-anywhere">{file.name}</p>
          {"category" in file && <Badge variant="outline">{labels[file.category]}</Badge>}
        </div>
        <p className="text-xs wrap-anywhere text-muted-foreground">{facts.join(" · ")}</p>
      </div>
    </div>
  );
}

export function DeleteFile({
  file,
  remove,
  disabled,
}: {
  file: LibraryAttachment | SelectedAttachment;
  remove: () => void;
  disabled: boolean;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const title = gt("Delete file");
  const inUse = "usageCount" in file && file.usageCount > 0;
  const hint = inUse ? gt("Remove this file from all applications before deleting it.") : title;
  return (
    <>
      <Tooltip>
        <TooltipTrigger render={<span className="inline-flex" />}>
          <Button
            variant="ghost-destructive"
            size="icon-sm"
            aria-label={title}
            disabled={disabled || inUse}
            onClick={() => setOpen(true)}
          >
            <Trash2 />
          </Button>
        </TooltipTrigger>
        <TooltipPopup>{hint}</TooltipPopup>
      </Tooltip>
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
