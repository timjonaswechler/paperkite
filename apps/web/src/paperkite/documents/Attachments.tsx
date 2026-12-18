import { type SelectedAttachment } from "@paperkite/contracts/attachments";
import { useGT } from "gt-react";
import { ArrowDown, ArrowUp, Eye, FolderOpen, Paperclip, X } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/ui/button";
import { AttachmentViewer } from "./AttachmentViewer";
import { DeleteFile, Summary, UploadFiles, useAttachments } from "./AttachmentControls";
import { LibraryDialog } from "./AttachmentLibrary";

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
          {gt(
            "Paperkite stores files on this server. Page selection and order apply only to this application.",
          )}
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
