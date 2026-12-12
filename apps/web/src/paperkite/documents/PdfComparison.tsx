import { Base64 } from "effect/encoding";
import * as Result from "effect/Result";
import { useGT } from "gt-react";
import { ZoomIn, ZoomOut } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useState } from "react";
import { openPdf } from "../../components/files/pdfDocument";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../../components/ui/select";
import { Spinner } from "../../components/ui/spinner";

function bytes(data: string) {
  const decoded = Base64.decode(data);
  if (Result.isFailure(decoded)) throw new Error("Invalid PDF");
  return new Uint8Array(decoded.success).buffer;
}

async function paint(pdf: PDFDocumentProxy, number: number, signal: AbortSignal) {
  if (number > pdf.numPages) return null;
  const page = await pdf.getPage(number);
  signal.throwIfAborted();
  const viewport = page.getViewport({ scale: 2 });
  const width = Math.ceil(viewport.width);
  const height = Math.ceil(viewport.height);
  if (width * height > 8 * 1024 * 1024 || Math.max(width, height) > 8192)
    throw new Error("Page too large");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const task = page.render({ canvas, viewport, background: "white" });
  const cancel = () => task.cancel();
  signal.addEventListener("abort", cancel);
  try {
    await task.promise;
    return { canvas, width: viewport.width, height: viewport.height };
  } finally {
    signal.removeEventListener("abort", cancel);
    page.cleanup();
  }
}

type Page = Awaited<ReturnType<typeof paint>>;
function pixels(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Page unavailable");
  return new Uint32Array(context.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
}

// Compare every pixel at 144 dpi. Group adjacent marks so a single changed pixel
// stays visible even when both pages are scaled down to fit a phone.
function marks(before: Page, after: Page) {
  const width = Math.max(before?.canvas.width ?? 0, after?.canvas.width ?? 0);
  const height = Math.max(before?.canvas.height ?? 0, after?.canvas.height ?? 0);
  const resized = before?.width !== after?.width || before?.height !== after?.height;
  let path = "";
  if (before && after) {
    const a = pixels(before.canvas);
    const b = pixels(after.canvas);
    const w = Math.min(before.canvas.width, after.canvas.width);
    const h = Math.min(before.canvas.height, after.canvas.height);
    const tile = 16;
    for (let y = 0; y < h; y += tile) {
      let start = -1;
      for (let x = 0; x < w; x += tile) {
        let changed = false;
        for (let j = y; !changed && j < Math.min(y + tile, h); j++) {
          const left = j * before.canvas.width;
          const right = j * after.canvas.width;
          for (let i = x; i < Math.min(x + tile, w); i++) {
            if (a[left + i] !== b[right + i]) {
              changed = true;
              break;
            }
          }
        }
        if (changed && start < 0) start = x;
        if (start >= 0 && (!changed || x + tile >= w)) {
          const end = changed ? Math.min(x + tile, w) : x;
          path += `M${start} ${y}H${end}v${tile}H${start}Z`;
          start = -1;
        }
      }
    }
  }
  return { width, height, resized, path };
}

async function compare(previous: string, current: string, signal: AbortSignal, urls: string[]) {
  const left = bytes(previous);
  const right = bytes(current);
  const first = openPdf(left);
  const second = openPdf(right);
  let size = 0;
  const image = async (page: Page) => {
    if (!page) return null;
    const { canvas } = page;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
    signal.throwIfAborted();
    if (!blob || (size += blob.size) > 64 * 1024 * 1024) throw new Error("Image limit exceeded");
    const url = URL.createObjectURL(blob);
    urls.push(url);
    const result = { url, width: canvas.width, height: canvas.height };
    canvas.width = 0;
    return result;
  };
  try {
    const [a, b] = await Promise.all([first.promise, second.promise]);
    const count = Math.max(a.numPages, b.numPages);
    if (!count || count > 100) throw new Error("Page limit exceeded");
    const pages = [];
    for (let n = 1; n <= count; n++) {
      signal.throwIfAborted();
      const before = await paint(a, n, signal);
      const after = await paint(b, n, signal);
      const diff = marks(before, after);
      pages.push({ ...diff, number: n, before: await image(before), after: await image(after) });
    }
    return pages;
  } finally {
    await Promise.allSettled([first.destroy(), second.destroy()]);
  }
}

export default function PdfComparison({
  previous,
  current,
  from,
  to,
  onCompared,
}: {
  previous: string;
  current: string;
  from: string;
  to: string;
  onCompared: ((value: boolean) => void) | undefined;
}) {
  const gt = useGT();
  const [pages, setPages] = useState<Awaited<ReturnType<typeof compare>> | null>(null);
  const [number, select] = useState(1);
  const [show, setShow] = useState(true);
  const [zoom, setZoom] = useState(false);
  const [pair, retry] = useState({ previous, current });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- own the PDF worker tasks and page image URLs for this pair of proofs
  useEffect(() => {
    const controller = new AbortController();
    const urls: string[] = [];
    void compare(pair.previous, pair.current, controller.signal, urls)
      .then((result) => {
        if (controller.signal.aborted) return;
        select(result.find((p) => p.path || p.resized)?.number ?? 1);
        setPages(result);
        onCompared?.(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPages([]);
      });
    return () => {
      controller.abort();
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [pair, onCompared]);
  if (!pages)
    return (
      <p role="status" className="flex items-center gap-2 text-sm">
        <Spinner />
        {gt("Comparing all pages…")}
      </p>
    );
  const page = pages[number - 1];
  if (!page)
    return (
      <div role="alert" className="space-y-2 text-sm text-destructive">
        <p>{gt("Could not compare all pages. Check the PDFs and try again.")}</p>
        <Button
          variant="outline"
          onClick={() => {
            setPages(null);
            retry({ previous, current });
          }}
        >
          {gt("Try again")}
        </Button>
      </div>
    );
  const changed = pages.filter((p) => p.path || p.resized);
  return (
    <section className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <div className="max-w-full">
          <Select
            value={number}
            onValueChange={(n) => {
              if (n) select(n);
            }}
          >
            <SelectTrigger aria-label={gt("Page")}>
              {gt("Page {page} of {total}", { page: number, total: pages.length })}
            </SelectTrigger>
            <SelectPopup>
              {pages.map((p) => (
                <SelectItem key={p.number} value={p.number}>
                  {p.path || p.resized
                    ? gt("Page {page} · changed", { page: p.number })
                    : gt("Page {number}", { number: p.number })}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
        <p role="status" className="mr-auto text-muted-foreground">
          {changed.length
            ? gt("Changed pages: {pages}", { pages: changed.map((p) => p.number).join(", ") })
            : gt("No visual differences")}
        </p>
        {changed.length > 0 && (
          <label className="flex items-center gap-2">
            <Checkbox checked={show} onCheckedChange={setShow} />
            {gt("Highlight changes")}
          </label>
        )}
        <Button size="sm" variant="outline" onClick={() => setZoom(!zoom)}>
          {zoom ? <ZoomOut /> : <ZoomIn />}
          {zoom ? gt("Fit") : gt("Zoom in")}
        </Button>
      </div>
      {page.resized && (
        <p className="text-sm font-medium">
          {!page.before
            ? gt("Page added")
            : !page.after
              ? gt("Page removed")
              : gt("Page size changed")}
        </p>
      )}
      <div className="max-h-[60dvh] overflow-auto rounded-lg border bg-muted/40">
        <div
          className={
            zoom ? "grid min-w-[96rem] grid-cols-2 gap-3 p-3" : "grid gap-3 p-3 sm:grid-cols-2"
          }
        >
          {(["before", "after"] as const).map((side) => {
            const item = page[side];
            const title = side === "before" ? from : to;
            return (
              <figure className="min-w-0" key={side}>
                <figcaption className="mb-2 text-sm font-medium wrap-anywhere">{title}</figcaption>
                {item ? (
                  <svg
                    role="img"
                    aria-label={title}
                    className="block w-full"
                    viewBox={`0 0 ${page.width} ${page.height}`}
                  >
                    <image href={item.url} width={item.width} height={item.height} />
                    {show && page.path && (
                      <path
                        d={page.path}
                        fill="var(--color-orange-400)"
                        fillOpacity=".32"
                        stroke="var(--color-orange-600)"
                        strokeWidth="1.5"
                      />
                    )}
                    {show && page.resized && (
                      <rect
                        width={item.width}
                        height={item.height}
                        fill="none"
                        stroke="var(--color-orange-600)"
                        strokeWidth="10"
                      />
                    )}
                  </svg>
                ) : (
                  <p className="text-sm text-muted-foreground">{gt("No corresponding page")}</p>
                )}
              </figure>
            );
          })}
        </div>
      </div>
    </section>
  );
}
