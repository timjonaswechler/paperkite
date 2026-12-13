import { pageNumbers } from "@paperkite/contracts/attachments";
import type { PackageSource } from "@paperkite/contracts/packages";
import { Base64 } from "effect/encoding";
import * as Result from "effect/Result";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";
import { openPdf } from "../../components/files/pdfDocument";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
  DialogFooter,
} from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { Spinner } from "../../components/ui/spinner";
import { requestAttachment } from "./attachmentApi";
import { requestDocument } from "./documentApi";

async function thumbnails(
  applicationId: string,
  source: PackageSource,
  signal: AbortSignal,
  report: (total: number, images: string[]) => void,
) {
  const { key } = source;
  const result =
    key === "cv" || key === "cover"
      ? await requestDocument(
          { action: "pdf", applicationId, kind: key, revision: Number(source.version) },
          signal,
        )
      : await requestAttachment({ action: "read", id: key, applicationId, pages: "" }, signal);
  if (result.type !== "pdf" && result.type !== "file") throw new Error("Missing file");
  const decoded = Base64.decode(result.data);
  if (Result.isFailure(decoded)) throw new Error("Invalid PDF");
  signal.throwIfAborted();
  const task = openPdf(new Uint8Array(decoded.success).buffer);
  const images: string[] = [];
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 100) throw new Error("Too many pages");
    report(pdf.numPages, []);
    for (let i = 1; i <= pdf.numPages; i++) {
      signal.throwIfAborted();
      const page = await pdf.getPage(i);
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 280 / Math.max(natural.width, natural.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const render = page.render({ canvas, viewport, background: "white" });
      const stop = () => render.cancel();
      signal.addEventListener("abort", stop);
      try {
        await render.promise;
        images.push(canvas.toDataURL("image/jpeg", 0.83));
      } finally {
        signal.removeEventListener("abort", stop);
        page.cleanup();
      }
      if (i === 1 || i % 4 === 0 || i === pdf.numPages) report(pdf.numPages, images.slice());
    }
  } finally {
    await task.destroy();
  }
}

export default function PackagePages({
  applicationId,
  source,
  title,
  initial,
  close,
  apply,
}: {
  applicationId: string;
  source: PackageSource;
  title: string;
  initial: string;
  close: () => void;
  apply: (value: string) => void;
}) {
  const gt = useGT();
  const [value, setValue] = useState(initial);
  const [empty, setEmpty] = useState(false);
  const [view, setView] = useState<{ total: number; images: string[] } | null>();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one PDF worker renders the open source only, cancelled when the chooser closes
  useEffect(() => {
    const controller = new AbortController();
    void thumbnails(applicationId, source, controller.signal, (total, images) => {
      if (!controller.signal.aborted) setView({ total, images });
    }).catch(() => {
      if (!controller.signal.aborted) setView(null);
    });
    return () => controller.abort();
  }, [source, applicationId]);
  const total = view?.total ?? source.pageCount ?? 100;
  const selection = empty ? [] : pageNumbers(value, total);
  const valid = !!selection?.length;
  const update = (pages: number[]) => {
    setEmpty(!pages.length);
    setValue(pages.join(", "));
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="me-7">{title}</DialogTitle>
          <DialogDescription>
            {gt("Select pages in the order you want, or enter a range such as 3, 1-2.")}
          </DialogDescription>
          <div className="flex flex-wrap gap-2">
            <Input
              className="min-w-32 flex-1"
              aria-label={gt("PDF pages")}
              aria-invalid={!valid}
              maxLength={500}
              placeholder={empty ? gt("Select pages") : gt("All pages")}
              value={value}
              onChange={(event) => {
                setEmpty(false);
                setValue(event.currentTarget.value);
              }}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setValue("");
                setEmpty(false);
              }}
            >
              {gt("All pages")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => update([])}>
              {gt("Clear selection")}
            </Button>
          </div>
          {!valid && !empty && (
            <p role="alert" className="text-sm text-destructive">
              {gt("Check the page numbers and remove duplicates.")}
            </p>
          )}
        </DialogHeader>
        <DialogPanel>
          {view === null ? (
            <p role="alert">{gt("Could not load this attachment.")}</p>
          ) : !view ? (
            <Spinner />
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3">
              {view.images.map((image, index) => {
                const n = index + 1;
                const order = selection?.indexOf(n) ?? -1;
                return (
                  <label
                    key={n}
                    className={
                      "cursor-pointer space-y-2 rounded-lg border p-2 " +
                      (order !== -1 ? "border-primary bg-primary/5" : "bg-muted/30")
                    }
                  >
                    <img
                      alt=""
                      className="aspect-[3/4] w-full rounded-sm bg-white object-contain shadow-sm"
                      src={image}
                    />
                    <span className="flex items-center gap-2 text-xs tabular-nums">
                      <Checkbox
                        aria-label={gt("Page {number}", { number: n })}
                        checked={order !== -1}
                        onCheckedChange={(checked) =>
                          update(
                            checked
                              ? [...(selection ?? []), n]
                              : (selection ?? []).filter((p) => p !== n),
                          )
                        }
                      />
                      {gt("Page {number}", { number: n })}
                      {order !== -1 && (
                        <span className="ms-auto font-medium text-primary">#{order + 1}</span>
                      )}
                    </span>
                  </label>
                );
              })}
              {view.images.length < total && <Spinner />}
            </div>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {gt("Cancel")}
          </Button>
          <Button
            disabled={!valid || !view}
            onClick={() =>
              apply(
                selection?.length === total && selection.every((n, i) => n === i + 1)
                  ? ""
                  : value.trim(),
              )
            }
          >
            {gt("Apply selection")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
