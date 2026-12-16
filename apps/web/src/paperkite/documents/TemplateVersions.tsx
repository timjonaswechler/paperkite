import type { Mapping, Template, TemplateDetails } from "@paperkite/contracts/documents";
import { Base64 } from "effect/encoding";
import * as Result from "effect/Result";
import { BuildSummary } from "./TemplateBuild";
import { useGT } from "gt-react";
import { Download, FilePenLine } from "lucide-react";
import { lazy, Suspense, useState, useEffect } from "react";
import { Button } from "../../components/ui/button";
import {
  DialogHeader,
  DialogPanel,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "../../components/ui/dialog";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../../components/ui/select";
import { Spinner } from "../../components/ui/spinner";
import { Pdf, useFieldLabels, useDocumentActions } from "./Controls";
import { requestDocument } from "./documentApi";

const PdfComparison = lazy(() => import("./PdfComparison"));

export function useVersionLabel() {
  const gt = useGT();
  return (item: Template) =>
    gt("{name} · Version {version}", { name: item.name, version: item.version });
}

export function Details({
  id,
  children,
}: {
  id: string;
  children: (data: TemplateDetails) => React.ReactNode;
}) {
  const gt = useGT();
  const [data, setData] = useState<TemplateDetails | null>();
  const [query, retry] = useState({ action: "template" as const, id });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetch the selected proof only while its version is open
  useEffect(() => {
    const controller = new AbortController();
    void requestDocument(query, controller.signal).then((result) => {
      if (!controller.signal.aborted) setData(result.type === "template" ? result : null);
    });
    return () => controller.abort();
  }, [query]);
  if (data === null)
    return (
      <div role="alert" className="space-y-2 text-sm">
        <p>{gt("Could not load this version.")}</p>
        <Button
          variant="outline"
          onClick={() => {
            setData(undefined);
            retry({ action: "template", id });
          }}
        >
          {gt("Try again")}
        </Button>
      </div>
    );
  return data ? children(data) : <Spinner />;
}

function Bindings({
  mappings,
  previous,
}: {
  mappings: readonly Mapping[];
  previous?: readonly Mapping[];
}) {
  const gt = useGT();
  const labels = useFieldLabels();
  const same = (a: Mapping, b: Mapping) =>
    a.index === b.index && a.match === b.match && a.source === b.source && a.label === b.label;
  const removed = previous?.filter((m) => !mappings.some((n) => same(m, n))) ?? [];
  const added = mappings.filter((m) => previous && !previous.some((n) => same(m, n)));
  const row = (item: Mapping, change?: string) => (
    <li
      key={JSON.stringify([item.index, item.match, change])}
      className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-1.5"
    >
      {change && <span className="font-medium">{change}</span>}
      <span className="text-muted-foreground">
        {gt("Passage {number}", { number: item.index + 1 })}
      </span>
      <span className="min-w-0 flex-1 wrap-anywhere">{item.match}</span>
      <span className="min-w-0 wrap-anywhere">
        {labels[item.source]}
        {item.label !== labels[item.source] && " · " + item.label}
      </span>
    </li>
  );
  return (
    <div className="space-y-2 text-sm">
      {previous &&
        (added.length || removed.length ? (
          <details open className="rounded-lg border px-3 py-2">
            <summary className="cursor-pointer font-medium">{gt("Field changes")}</summary>
            <ul className="mt-1 max-h-40 divide-y overflow-auto text-xs">
              {removed.map((m) => row(m, gt("Removed")))}
              {added.map((m) => row(m, gt("Added")))}
            </ul>
          </details>
        ) : (
          <p className="text-muted-foreground">{gt("Field assignments unchanged")}</p>
        ))}
      <details className="rounded-lg border px-3 py-2">
        <summary className="cursor-pointer font-medium">
          {gt("Field assignments ({count})", { count: mappings.length })}
        </summary>
        <ul className="mt-1 max-h-52 divide-y overflow-auto text-xs">
          {mappings.map((m) => row(m))}
        </ul>
      </details>
    </div>
  );
}

export function Baseline({
  base,
  children,
}: {
  base: TemplateDetails;
  children: (pdf: string) => React.ReactNode;
}) {
  const gt = useGT();
  const [pdf, setPdf] = useState(base.proof);
  const { run, error, busy } = useDocumentActions();
  const render = async () => {
    const result = await run({
      action: "preview",
      templateId: base.template.id,
      fields: base.fields,
    });
    if (result.type === "pdf") setPdf(result.data);
  };
  return (
    <>
      {!base.proof && (
        <p className="text-sm text-muted-foreground">
          {gt(
            "This older template has no archived PDF. Recreate it using its original field values.",
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {pdf ? (
        children(pdf)
      ) : (
        <Button disabled={busy} onClick={() => void render()}>
          {busy && <Spinner />}
          {gt("Recreate reference PDF")}
        </Button>
      )}
    </>
  );
}

export function VersionReview({
  baseId,
  proof,
  mappings,
  title,
  onCompared,
}: {
  baseId: string;
  proof: string;
  mappings: readonly Mapping[];
  title: string;
  onCompared?: (value: boolean) => void;
}) {
  const label = useVersionLabel();
  return (
    <Details key={baseId} id={baseId}>
      {(base) => (
        <div className="min-w-0 space-y-3">
          <Baseline base={base}>
            {(previous) => (
              <Suspense fallback={<Spinner />}>
                <PdfComparison
                  previous={previous}
                  current={proof}
                  from={label(base.template)}
                  to={title}
                  onCompared={onCompared}
                />
              </Suspense>
            )}
          </Baseline>
          <Bindings mappings={mappings} previous={base.mappings} />
        </div>
      )}
    </Details>
  );
}

export async function downloadOriginal(
  selected: Template,
  label: string,
  run: ReturnType<typeof useDocumentActions>["run"],
) {
  const result = await run({ action: "original", id: selected.id });
  if (result.type !== "original") return;
  const bytes = Base64.decode(result.original.data);
  if (Result.isFailure(bytes)) return;
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(bytes.success)], { type: "application/octet-stream" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = label.replaceAll(/[/\\:*?"<>|\r\n]/g, "_") + "." + result.original.format;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function TemplateVersions({
  versions,
  selected,
  onSelect,
  onRevise,
  busy,
  error,
}: {
  versions: readonly Template[];
  selected: Template;
  onSelect: (item: Template) => void;
  onRevise: () => void;
  busy: boolean;
  error: string;
}) {
  const gt = useGT();
  const label = useVersionLabel();
  const download = useDocumentActions();
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {selected.kind === "cv" ? gt("CV versions") : gt("Cover letter versions")}
        </DialogTitle>
        <DialogDescription>
          {gt("Releasing a new version keeps existing applications and your profile unchanged.")}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-[1_1_16rem]">
            <Select
              value={selected.id}
              disabled={busy || download.busy}
              onValueChange={(id) => {
                const item = versions.find((v) => v.id === id);
                if (item) onSelect(item);
              }}
            >
              <SelectTrigger aria-label={gt("Template version")}>
                <span className="truncate">{label(selected)}</span>
              </SelectTrigger>
              <SelectPopup>
                {versions.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {label(v)} · {v.format.toUpperCase()}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
          <Button
            variant="outline"
            disabled={download.busy || busy}
            onClick={() => void downloadOriginal(selected, label(selected), download.run)}
          >
            {download.busy ? <Spinner /> : <Download />}
            {gt("Download original")}
          </Button>
        </div>
        {(download.error || error) && (
          <p role="alert" className="text-sm text-destructive">
            {download.error || error}
          </p>
        )}
        <Details key={selected.id} id={selected.id}>
          {(data) => (
            <div className="space-y-3">
              {data.main && <p className="font-mono text-xs wrap-anywhere">{data.main}</p>}
              {data.build && <BuildSummary build={data.build} />}
              {data.template.baseId && (
                <p className="text-xs text-muted-foreground">
                  {data.sourceChanged
                    ? gt("Original file replaced")
                    : gt("Original file unchanged")}
                </p>
              )}
              {data.template.baseId && data.proof ? (
                <VersionReview
                  baseId={data.template.baseId}
                  proof={data.proof}
                  title={label(data.template)}
                  mappings={data.mappings}
                />
              ) : (
                <>
                  <Bindings mappings={data.mappings} />
                  <Baseline base={data}>
                    {(pdf) => <Pdf data={pdf} title={label(selected)} />}
                  </Baseline>
                </>
              )}
            </div>
          )}
        </Details>
      </DialogPanel>
      <DialogFooter>
        <Button disabled={busy || download.busy} onClick={onRevise}>
          {busy ? <Spinner /> : <FilePenLine />}
          {gt("Create new version")}
        </Button>
      </DialogFooter>
    </>
  );
}
