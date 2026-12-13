import {
  pageNumbers,
  type Attachment,
  type SelectedAttachment,
} from "@paperkite/contracts/attachments";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogPopup,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogFooter,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { Spinner } from "../../components/ui/spinner";
import { Pdf } from "./Controls";
import { requestAttachment } from "./attachmentApi";

export function AttachmentViewer({
  file,
  close,
  save,
  busy = false,
  error,
}: {
  file: Attachment | SelectedAttachment;
  close: () => void;
  save?: (pages: string) => void;
  busy?: boolean;
  error?: string;
}) {
  const gt = useGT();
  const initial = "pages" in file ? file.pages : "";
  const editable = save && "pages" in file && file.format === "pdf" && file.pageCount > 1;
  const [pages, setPages] = useState(initial);
  const [query, setQuery] = useState({
    action: "read" as const,
    id: file.id,
    applicationId: file.applicationId,
    pages: initial,
  });
  const [data, setData] = useState<string | null>();
  const valid = pageNumbers(pages, file.pageCount) !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetch file contents only while previewing and cancel superseded page requests
  useEffect(() => {
    const controller = new AbortController();
    void requestAttachment(query, controller.signal).then((result) => {
      if (!controller.signal.aborted) setData(result.type === "file" ? result.data : null);
    });
    return () => controller.abort();
  }, [query]);
  const preview = (range: string) => {
    setData(undefined);
    setQuery({ ...query, pages: range });
  };
  const image = "data:image/" + file.format + ";base64," + data;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogPopup className="max-w-4xl">
        <DialogHeader>
          <DialogTitle className="me-8">{file.name}</DialogTitle>
          {editable && (
            <DialogDescription>
              {gt(
                "Choose from {count} pages. Enter pages in order, e.g. 1, 3-5. Leave blank for all pages.",
                { count: file.pageCount },
              )}
            </DialogDescription>
          )}
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-3">
            {editable && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    className="min-w-32 flex-1"
                    aria-label={gt("PDF pages")}
                    placeholder={gt("All pages")}
                    maxLength={500}
                    aria-invalid={!valid}
                    value={pages}
                    onChange={(event) => setPages(event.currentTarget.value)}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!valid || query.pages === pages.trim()}
                    onClick={() => preview(pages.trim())}
                  >
                    {gt("Preview selection")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!query.pages}
                    onClick={() => preview("")}
                  >
                    {gt("Show original")}
                  </Button>
                </div>
                {!valid && (
                  <p role="alert" className="text-sm text-destructive">
                    {gt("Check the page numbers and remove duplicates.")}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {query.pages
                    ? gt("Selected pages · {pages}", { pages: query.pages })
                    : gt("Original file")}
                </p>
              </div>
            )}
            {data === undefined ? (
              <Spinner />
            ) : data === null ? (
              <div role="alert" className="space-y-2 text-sm text-destructive">
                <p>{gt("Could not load this attachment.")}</p>
                <Button variant="outline" onClick={() => preview(query.pages)}>
                  {gt("Try again")}
                </Button>
              </div>
            ) : file.format === "pdf" ? (
              <Pdf
                data={data}
                title={file.name}
                filename={query.pages ? file.name.replace(/\.pdf$/i, "-selection.pdf") : file.name}
              />
            ) : (
              <div className="space-y-3">
                <Button
                  size="sm"
                  variant="outline"
                  render={<a href={image} download={file.name} />}
                >
                  {gt("Download image")}
                </Button>
                <img
                  className="mx-auto max-h-[60dvh] max-w-full object-contain"
                  src={image}
                  alt={file.name}
                />
              </div>
            )}
          </div>
        </DialogPanel>
        {editable && (
          <DialogFooter>
            {error && (
              <p role="alert" className="me-auto text-sm text-destructive">
                {error}
              </p>
            )}
            <Button disabled={busy} variant="outline" onClick={close}>
              {gt("Cancel")}
            </Button>
            <Button
              disabled={busy || !valid || pages.trim() === initial}
              onClick={() => save(pages.trim())}
            >
              {busy && <Spinner />}
              {gt("Save page selection")}
            </Button>
          </DialogFooter>
        )}
      </DialogPopup>
    </Dialog>
  );
}
