import { useGT } from "gt-react";
import { UploadCloud } from "lucide-react";
import { type DragEvent, type ReactNode, useRef, useState } from "react";
import { SettingsRow, SettingsSection } from "../../components/settings/settingsLayout";
import { Button } from "../../components/ui/button";
import { Spinner } from "../../components/ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../components/ui/tooltip";
import { cn } from "../../lib/utils";

type FileTarget = {
  disabled: boolean;
  onFiles: (files: File[]) => void;
};

function useDocumentDrop({ disabled, onFiles }: FileTarget) {
  const [dragging, setDragging] = useState(false);
  const handleFiles = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    // Disabled fieldsets block the file picker but still dispatch drag events.
    const allowed = !disabled && !event.currentTarget.closest("fieldset:disabled");
    if (event.type === "drop") {
      setDragging(false);
      if (allowed && event.dataTransfer.files.length) onFiles(Array.from(event.dataTransfer.files));
      return;
    }
    event.dataTransfer.dropEffect = allowed ? "copy" : "none";
    setDragging(allowed);
  };
  return {
    dragging,
    handlers: {
      onDragEnter: handleFiles,
      onDragOver: handleFiles,
      onDragLeave: (event: DragEvent<HTMLDivElement>) => {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        setDragging(false);
      },
      onDrop: handleFiles,
    },
  };
}

export function DocumentDropZone({
  className,
  children,
  ...target
}: FileTarget & { className: string; children: ReactNode }) {
  const { dragging, handlers } = useDocumentDrop(target);
  return (
    <div
      className={cn(
        "flex flex-wrap items-center rounded-lg border border-dashed",
        dragging ? "border-primary bg-primary/5" : "border-border bg-muted/20",
        className,
      )}
      {...handlers}
    >
      {children}
    </div>
  );
}

type FilePicker = FileTarget & {
  accept: string;
  multiple?: boolean;
};

export function DocumentFileButton({
  accept,
  multiple,
  disabled,
  onFiles,
  title,
  dropTarget,
  children,
  variant = "outline",
  size = "sm-multiline",
}: FilePicker & {
  title?: string | undefined;
  dropTarget?: ReactNode;
  children: ReactNode;
  variant?: "outline" | "default";
  size?: "sm-multiline" | "multiline";
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        disabled={disabled}
        accept={accept}
        multiple={multiple}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          if (files.length) onFiles(files);
        }}
      />
      {dropTarget && (
        <div className="min-w-0 flex-1 rounded-lg border border-dashed border-input">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  className="w-full"
                  variant="ghost-muted"
                  size="sm-multiline"
                  disabled={disabled}
                  onClick={() => input.current?.click()}
                />
              }
            >
              {dropTarget}
            </TooltipTrigger>
            <TooltipPopup>{title}</TooltipPopup>
          </Tooltip>
        </div>
      )}
      <Tooltip disabled={!title}>
        <TooltipTrigger
          render={
            <Button
              variant={variant}
              size={size}
              className="max-w-full"
              disabled={disabled}
              onClick={() => input.current?.click()}
            />
          }
        >
          {children}
        </TooltipTrigger>
        <TooltipPopup>{title}</TooltipPopup>
      </Tooltip>
    </>
  );
}

export function DocumentUploadRow({
  id,
  title,
  description,
  section,
  footer,
  status,
  loading,
  children,
  ...picker
}: FilePicker & {
  id?: string;
  title: string;
  section?: boolean;
  footer?: ReactNode;
  description?: string;
  status?: ReactNode;
  loading?: boolean;
  children: ReactNode;
}) {
  const gt = useGT();
  const { dragging, handlers } = useDocumentDrop(picker);
  const limit = picker.multiple
    ? gt("PDF, PNG or JPEG · 10 MiB per file · Up to 100 pages")
    : gt("DOCX, ODT or LaTeX ZIP up to 5 MiB · TEX up to 300 KB");
  const highlight = dragging && "bg-primary/5 outline-2 -outline-offset-2 outline-primary";
  const content = (
    <div className={cn("min-w-0 space-y-2", !section && "mt-3 mb-2")}>
      {children}
      {section && description && <p className="text-xs text-muted-foreground">{description}</p>}
      <div className="flex flex-col gap-2 @min-[23rem]/documents:flex-row @min-[23rem]/documents:items-center">
        <DocumentFileButton
          {...picker}
          title={limit}
          size="multiline"
          dropTarget={
            <span
              className={cn(
                "flex w-full min-w-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs @min-[36rem]/documents:justify-between",
                dragging && "text-primary",
              )}
            >
              <span className="flex items-center gap-1.5">
                <UploadCloud className="size-4 shrink-0" aria-hidden="true" />
                {picker.multiple ? gt("Drop files here") : gt("Drop a file here")}
              </span>
              <span className="text-center text-2xs">
                {picker.multiple
                  ? gt("PDF, PNG or JPEG · 10 MiB per file")
                  : gt("DOCX, ODT, TEX or ZIP")}
              </span>
            </span>
          }
        >
          {loading && <Spinner />}
          {picker.multiple ? gt("Choose files") : gt("Choose file")}
        </DocumentFileButton>
      </div>
    </div>
  );
  if (section) {
    return (
      <SettingsSection {...handlers} id={id} title={title} className={cn("rounded-xl", highlight)}>
        <div
          role="group"
          aria-label={title}
          className="@container/documents min-w-0 px-3 py-3 sm:px-4"
        >
          {status}
          {content}
        </div>
        {footer}
      </SettingsSection>
    );
  }
  return (
    <SettingsRow
      id={id}
      {...handlers}
      role="group"
      aria-label={title}
      title={title}
      description={description}
      status={status}
      className={cn("@container/documents", highlight)}
    >
      {content}
    </SettingsRow>
  );
}
