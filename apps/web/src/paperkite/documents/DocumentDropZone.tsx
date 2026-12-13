import { type DragEvent, type ReactNode, useState } from "react";
import { cn } from "../../lib/utils";

export function DocumentDropZone({
  disabled,
  onFiles,
  className,
  children,
}: {
  disabled: boolean;
  onFiles: (files: File[]) => void;
  className: string;
  children: ReactNode;
}) {
  const [dragging, setDragging] = useState(false);
  const handleFiles = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.stopPropagation();
    // A disabled profile fieldset blocks the file picker but still dispatches drag events.
    const allowed = !disabled && !event.currentTarget.closest("fieldset:disabled");
    if (event.type === "drop") {
      setDragging(false);
      if (allowed && event.dataTransfer.files.length) onFiles(Array.from(event.dataTransfer.files));
      return;
    }
    event.dataTransfer.dropEffect = allowed ? "copy" : "none";
    setDragging(allowed);
  };
  return (
    <div
      className={cn(
        "flex flex-wrap items-center rounded-lg border border-dashed",
        dragging ? "border-primary bg-primary/5" : "border-border bg-muted/20",
        className,
      )}
      onDragEnter={handleFiles}
      onDragOver={handleFiles}
      onDragLeave={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        setDragging(false);
      }}
      onDrop={handleFiles}
    >
      {children}
    </div>
  );
}
