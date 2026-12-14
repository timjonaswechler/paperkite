import { useGT } from "gt-react";
import { UploadCloud } from "lucide-react";
import { type DragEvent, type ReactNode, useRef, useState } from "react";
import { SettingsRow, SettingsSection } from "../../components/settings/settingsLayout";
import { useSearchableSetting } from "../../components/settings/settingsSearch";
import { Button } from "../../components/ui/button";
import { Spinner } from "../../components/ui/spinner";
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
  children,
  variant = "outline",
  size = "sm-multiline",
}: FilePicker & {
  title?: string | undefined;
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
      <Button
        title={title}
        variant={variant}
        size={size}
        className="max-w-full"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {children}
      </Button>
    </>
  );
}

export function DocumentUploadSection({
  id,
  note,
  children,
}: {
  id: "document-templates" | "attachment-library";
  note: string;
  children: ReactNode;
}) {
  const setting = useSearchableSetting();
  return (
    <div className="space-y-2.5">
      <SettingsSection {...setting(id)}>{children}</SettingsSection>
      <p className="px-3 text-xs leading-normal text-muted-foreground sm:px-4">{note}</p>
    </div>
  );
}

export function DocumentUploadRow({
  title,
  description,
  status,
  loading,
  ...picker
}: FilePicker & {
  title: string;
  description: string;
  status?: ReactNode;
  loading?: boolean;
}) {
  const gt = useGT();
  const { dragging, handlers } = useDocumentDrop(picker);
  return (
    <SettingsRow
      {...handlers}
      role="group"
      aria-label={title}
      title={title}
      description={description}
      status={status}
      className={cn(dragging && "bg-primary/5 outline-2 -outline-offset-2 outline-primary")}
      control={
        <div
          className={cn(
            "flex w-full flex-wrap items-center justify-center gap-2 rounded-lg border border-dashed p-2 @min-[32rem]/settings-row:w-52 @min-[40rem]/settings-row:w-88 @min-[40rem]/settings-row:justify-between",
            dragging ? "border-primary text-primary" : "border-input text-muted-foreground",
          )}
        >
          <span className="flex items-center gap-2 px-1 text-xs">
            <UploadCloud className="size-4 shrink-0" aria-hidden="true" />
            {picker.multiple ? gt("Drop files here") : gt("Drop a file here")}
          </span>
          <DocumentFileButton {...picker}>
            {loading && <Spinner />}
            {picker.multiple ? gt("Choose files") : gt("Choose file")}
          </DocumentFileButton>
        </div>
      }
    />
  );
}
