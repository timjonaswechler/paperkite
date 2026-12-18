import {
  pdfName,
  type PackageSource,
  type PackageRecord,
  type PackagePlan,
  type Measurement,
} from "@paperkite/contracts/packages";
import { Base64 } from "effect/encoding";
import * as Result from "effect/Result";
import { useGT } from "gt-react";
import { Download, Eye, Archive, History, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../components/ui/dialog";
import { Spinner } from "../../components/ui/spinner";
import { Pdf } from "./Controls";
import { partKeys, sizeLabel, sourceTitle } from "./packageDraft";
import { requestPackage } from "./packageApi";

function download(name: string, blob: Blob) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function measured(bytes: number, limit: number | null) {
  return (
    <span
      className={limit !== null && bytes > limit ? "font-medium text-destructive" : "tabular-nums"}
    >
      {sizeLabel(bytes)}
      {limit !== null && " / " + sizeLabel(limit)}
    </span>
  );
}

export function PackageSizes({
  plan,
  files,
}: {
  plan: PackagePlan;
  files: readonly Measurement[];
}) {
  return (
    <ul className="space-y-1 text-sm">
      {files.map((f, i) => {
        const output = plan.outputs[i]!;
        return (
          <li key={output.name} className="flex flex-wrap justify-between gap-2">
            <span className="min-w-0 wrap-anywhere">{pdfName(output.name)}</span>
            {measured(f.bytes, output.maxBytes)}
          </li>
        );
      })}
      <li className="border-t pt-2 text-end font-medium">
        {measured(
          files.reduce((sum, f) => sum + f.bytes, 0),
          plan.maxBytes,
        )}
      </li>
    </ul>
  );
}

async function downloadArchive(
  name: string,
  plan: PackagePlan,
  read: (index: number) => Promise<string>,
) {
  const { default: JSZip } = await import("jszip");
  const archive = new JSZip();
  for (const [i, output] of plan.outputs.entries()) {
    archive.file(pdfName(output.name), await read(i), { base64: true });
  }
  download(name, await archive.generateAsync({ type: "blob", compression: "STORE" }));
}
function downloadPdf(name: string, data: string) {
  const bytes = Base64.decode(data);
  if (Result.isFailure(bytes)) throw new Error("Invalid PDF");
  download(name, new Blob([new Uint8Array(bytes.success)], { type: "application/pdf" }));
}

function SavedPackage({
  applicationId,
  record,
  sources,
  reuse,
}: {
  applicationId: string;
  record: PackageRecord;
  sources: readonly PackageSource[];
  reuse: (plan: PackagePlan) => void;
}) {
  const gt = useGT();
  const [preview, setPreview] = useState<{ name: string; data: string }>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { plan, files } = record;
  const changed = record.sources.some(
    (s) => !sources.some((t) => t.key === s.key && s.version === t.version),
  );
  const read = async (index: number) => {
    const result = await requestPackage({ action: "read", id: record.id, applicationId, index });
    if (result.type !== "pdf") throw new Error("Missing file");
    return result.data;
  };
  const run = async (action: "zip" | "preview" | "pdf", index = 0) => {
    setBusy(true);
    setFailed(false);
    try {
      if (action === "zip") {
        await downloadArchive(gt("Application package") + ".zip", plan, read);
      } else {
        const data = await read(index);
        const name = pdfName(plan.outputs[index]!.name);
        if (action === "preview") setPreview({ name, data });
        else downloadPdf(name, data);
      }
    } catch {
      setFailed(true);
    }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm">
          {gt("Total size")} ·{" "}
          {measured(
            files.reduce((sum, f) => sum + f.bytes, 0),
            plan.maxBytes,
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {busy && <Spinner />}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => reuse(plan)}>
            <Copy />
            {gt("Reuse layout")}
          </Button>
          {files.length > 1 && (
            <Button size="sm" disabled={busy} onClick={() => void run("zip")}>
              <Archive />
              {gt("Download ZIP")}
            </Button>
          )}
        </div>
      </div>
      {changed && (
        <p className="text-sm text-muted-foreground">
          {gt("Sources have changed. These downloads still contain the original versions.")}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {gt("Could not load this attachment.")}
        </p>
      )}
      <ul className="divide-y border-t">
        {files.map((f, i) => {
          const output = plan.outputs[i]!;
          const keys = partKeys(output.parts);
          return (
            <li key={output.name} className="flex flex-wrap items-start gap-3 pt-3 pb-2">
              <div className="min-w-40 flex-1 space-y-1 text-sm wrap-anywhere">
                <p className="font-medium">{pdfName(output.name)}</p>
                <p className="text-xs text-muted-foreground">
                  {gt("{count, plural, one {# page} other {# pages}}", { count: f.count })} ·{" "}
                  {f.dpi > 0 && sizeLabel(f.initial) + " → "}
                  {measured(f.bytes, output.maxBytes)}
                  {f.dpi > 0 && " · " + f.dpi + " dpi"}
                </p>
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer">{gt("Included documents")}</summary>
                  <ol className="mt-1 list-decimal space-y-1 ps-4">
                    {output.parts.map((part, k) => {
                      const s = record.sources.find((v) => v.key === part.key)!;
                      return (
                        <li key={keys[k]}>
                          {sourceTitle(s, gt)}
                          {s.size === null &&
                            " · " + gt("Revision {number}", { number: part.version })}
                          {s.format === "pdf" && " · " + (part.pages || gt("All pages"))}
                        </li>
                      );
                    })}
                  </ol>
                </details>
              </div>
              <div className="ms-auto flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void run("preview", i)}
                >
                  <Eye />
                  {gt("Preview")}
                </Button>
                <Button
                  variant={files.length === 1 ? "default" : "outline"}
                  size="sm"
                  disabled={busy}
                  onClick={() => void run("pdf", i)}
                >
                  <Download />
                  {gt("Download")}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {preview && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setPreview(undefined);
          }}
        >
          <DialogPopup className="max-w-4xl">
            <DialogHeader>
              <DialogTitle className="me-7">{preview.name}</DialogTitle>
            </DialogHeader>
            <DialogPanel>
              <Pdf data={preview.data} title={preview.name} filename={preview.name} />
            </DialogPanel>
          </DialogPopup>
        </Dialog>
      )}
    </div>
  );
}

export function PackageResults({
  applicationId,
  history,
  sources,
  more,
  load,
  reuse,
}: {
  applicationId: string;
  history: readonly PackageRecord[];
  sources: readonly PackageSource[];
  more: boolean;
  load: () => void;
  reuse: (plan: PackagePlan) => void;
}) {
  const gt = useGT();
  const [latest, ...older] = history;
  const [expanded, setExpanded] = useState<string>();
  if (!latest) return null;
  const render = (r: PackageRecord) => (
    <SavedPackage
      key={r.id}
      applicationId={applicationId}
      sources={sources}
      record={r}
      reuse={reuse}
    />
  );
  return (
    <section className="space-y-4 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{gt("Latest package")}</h3>
        <time className="text-xs text-muted-foreground">
          {new Date(latest.created).toLocaleString()}
        </time>
      </div>
      <p className="text-sm text-muted-foreground">
        {gt("Downloads save a copy on this device. You send the application yourself.")}
      </p>
      {render(latest)}
      {older.length > 0 && (
        <div className="space-y-2 border-t pt-3">
          <h4 className="flex items-center gap-2 text-sm font-medium">
            <History className="size-4" />
            {gt("Earlier packages")}
          </h4>
          {older.map((r) => (
            <details
              key={r.id}
              open={expanded === r.id}
              onToggle={(event) => {
                if (event.currentTarget.open) setExpanded(r.id);
                else setExpanded((value) => (value === r.id ? undefined : value));
              }}
              className="space-y-2 text-sm"
            >
              <summary className="cursor-pointer truncate py-1 text-muted-foreground">
                {new Date(r.created).toLocaleString()} ·{" "}
                {r.plan.outputs.map((o) => pdfName(o.name)).join(", ")}
              </summary>
              {expanded === r.id && render(r)}
            </details>
          ))}
          {more && (
            <Button variant="outline" size="sm" onClick={load}>
              {gt("Load more")}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
