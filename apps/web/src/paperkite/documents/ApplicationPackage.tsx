import {
  PackagePlan,
  maxOutputs,
  pdfName,
  validatePlan,
  type PackageResult,
  type Measurement,
} from "@paperkite/contracts/packages";
import { useGT } from "gt-react";
import {
  ArrowDownToLine,
  FilePlus2,
  Files,
  FolderOpen,
  Layers,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { Input } from "../../components/ui/input";
import { Spinner } from "../../components/ui/spinner";
import { readLocalStorageValue, setLocalStorageItem } from "../../hooks/useLocalStorage";
import { randomUUID } from "../../lib/utils";
import { requestPackage } from "./packageApi";
import {
  asBytes,
  preset,
  toDraft,
  toPlan,
  unusedName,
  type Draft,
  type DraftFile,
  type Preset,
} from "./packageDraft";
import { PackageParts } from "./PackageParts";
import { PackageResults, PackageSizes } from "./PackageResults";

type State = Extract<PackageResult, { type: "state" }>;
type Reason = Extract<PackageResult, { type: "error" }>["reason"] | "number";

function Limit({
  label,
  value,
  update,
}: {
  label: string;
  value: string;
  update: (value: string) => void;
}) {
  const gt = useGT();
  return (
    <label className="block min-w-0 space-y-1 text-xs font-medium">
      <span>{label}</span>
      <Input
        inputMode="decimal"
        maxLength={12}
        placeholder={gt("No limit")}
        aria-label={label}
        aria-invalid={Number.isNaN(asBytes(value))}
        value={value}
        onChange={(event) => update(event.currentTarget.value)}
      />
    </label>
  );
}

function Builder({ applicationId, initial }: { applicationId: string; initial: State }) {
  const gt = useGT();
  const storageKey = "paperkite:single-server-v2:package:" + applicationId;
  const [state, setState] = useState(initial);
  const { sources, history } = state;
  const [draft, setDraft] = useState<Draft>(() =>
    toDraft(
      readLocalStorageValue(storageKey, toPlan(preset("one", initial.sources, gt)), PackagePlan),
    ),
  );
  const [undo, setUndo] = useState<Draft>();
  const [index, select] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Reason>();
  const [oversize, setOversize] = useState<readonly Measurement[]>();
  const [saved, setSaved] = useState(true);
  const [id, setId] = useState(() => randomUUID());
  const builder = useRef<HTMLElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const messages: Record<Reason, string> = {
    number: gt("Enter a positive size in MB or leave the field blank."),
    empty: gt("Add at least one document to each PDF."),
    name: gt("Use a different, valid filename for each PDF."),
    pages: gt("Check the page numbers and remove duplicates."),
    conflict: gt("Sources have changed. Review the current documents before building."),
    limit: gt(
      "Package too large. Use up to 96 MiB of source files, 500 pages per PDF and 64 MiB total output. Each PDF may be up to 24 MiB.",
    ),
    renderer: gt("Could not create the PDFs. Check the source files and the isolated renderer."),
    storage: gt("Could not read or save the document. Please try again."),
  };
  const plan = toPlan(draft);
  const invalidLimit =
    Number.isNaN(plan.maxBytes) || plan.outputs.some((o) => Number.isNaN(o.maxBytes));
  const issue = invalidLimit ? "number" : validatePlan(plan, sources);
  const file = draft.files[index];
  const change = (next: Draft, selected = index) => {
    setUndo(draft);
    setDraft(next);
    select(selected);
    setId(randomUUID());
    setError(undefined);
    setOversize(undefined);
    const value = toPlan(next);
    try {
      if (Number.isNaN(value.maxBytes) || value.outputs.some((o) => Number.isNaN(o.maxBytes)))
        return;
      setLocalStorageItem(storageKey, value, PackagePlan);
      setSaved(true);
    } catch {
      setSaved(false);
    }
  };
  const edit = (patch: Partial<DraftFile>) =>
    change({
      ...draft,
      files: draft.files.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    });
  const applyPreset = (mode: Preset) => {
    const next = preset(mode, sources, gt);
    change({ ...next, limit: draft.limit, compact: draft.compact }, 0);
  };
  const reload = async (older = false) => {
    setBusy(true);
    setError(undefined);
    const response = await requestPackage({
      action: "list",
      applicationId,
      before: older ? (history.at(-1)?.id ?? null) : null,
    });
    if (response.type === "state")
      setState(older ? { ...response, history: [...history, ...response.history] } : response);
    else setError("storage");
    setBusy(false);
  };
  const refresh = () => {
    change({
      ...draft,
      files: draft.files.map((item) => ({
        ...item,
        parts: item.parts.map((p) => {
          const current = sources.find((s) => s.key === p.key);
          if (!current || current.version === p.version) return p;
          return {
            ...p,
            version: current.version,
            pages: current.size === null ? p.pages : current.pages,
          };
        }),
      })),
    });
  };
  const build = async () => {
    if (busy || issue) return;
    setBusy(true);
    setError(undefined);
    setOversize(undefined);
    const result = await requestPackage({ action: "build", id, applicationId, plan });
    if (result.type === "created") {
      setState({
        ...state,
        history: [result.record, ...history.filter((r) => r.id !== result.record.id)],
      });
      results.current?.scrollIntoView({ block: "start" });
    } else if (result.type === "oversize") setOversize(result.files);
    else if (result.type === "error") {
      if (result.reason === "conflict") await reload();
      setError(result.reason);
    } else setError("storage");
    setBusy(false);
  };
  const presets = [
    { mode: "one", label: gt("All in one PDF"), icon: Layers },
    { mode: "group", label: gt("Group attachments"), icon: FolderOpen },
    { mode: "separate", label: gt("Separate PDFs"), icon: Files },
    { mode: "custom", label: gt("Start empty"), icon: FilePlus2 },
  ] as const;
  const unavailable = draft.files.some((f) =>
    f.parts.some((p) => !sources.some((s) => s.key === p.key)),
  );
  const alreadyBuilt = history.some((record) => record.id === id);
  return (
    <section ref={builder} className="@container/package mx-auto max-w-5xl space-y-5">
      <header className="space-y-1">
        <h2 className="text-lg font-medium">{gt("Prepare PDFs")}</h2>
        <p className="text-sm text-muted-foreground">
          {gt(
            "Combine saved documents and selected attachments for the upload fields in a job portal.",
          )}
        </p>
      </header>
      {!sources.length ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          {gt("Save a CV or cover letter, or select files under Application attachments first.")}
        </p>
      ) : (
        file && (
          <fieldset disabled={busy} className="min-w-0 space-y-4">
            <div className="flex flex-wrap gap-2">
              {presets.map(({ mode, label, icon: Icon }) => (
                <Button
                  key={mode}
                  variant="outline"
                  size="sm-multiline"
                  className="max-w-full"
                  onClick={() => applyPreset(mode)}
                >
                  <Icon />
                  {label}
                </Button>
              ))}
              {undo && (
                <Button
                  variant="ghost-muted"
                  size="sm"
                  onClick={() => {
                    change(undo, Math.min(index, undo.files.length - 1));
                    setUndo(undefined);
                  }}
                >
                  <Undo2 />
                  {gt("Undo")}
                </Button>
              )}
            </div>
            <div className="grid min-w-0 overflow-hidden rounded-xl border @min-[49rem]/package:grid-cols-[14rem_minmax(0,1fr)]">
              <div className="min-w-0 space-y-3 border-b bg-muted/25 p-3 @min-[49rem]/package:border-e @min-[49rem]/package:border-b-0">
                <div className="flex items-center justify-between gap-1">
                  <h3 className="text-sm font-medium">
                    {gt("PDF files")} · {draft.files.length}
                  </h3>
                  <Button
                    size="icon-sm"
                    variant="outline"
                    aria-label={gt("Add PDF")}
                    disabled={draft.files.length >= maxOutputs}
                    onClick={() =>
                      change(
                        {
                          ...draft,
                          files: [
                            ...draft.files,
                            {
                              uid: randomUUID(),
                              name: unusedName("PDF", draft.files),
                              limit: "",
                              parts: [],
                            },
                          ],
                        },
                        draft.files.length,
                      )
                    }
                  >
                    <Plus />
                  </Button>
                </div>
                <ol className="max-h-44 space-y-1 overflow-y-auto @min-[49rem]/package:max-h-96">
                  {draft.files.map((item, i) => (
                    <li key={item.uid}>
                      <Button
                        variant={index === i ? "secondary" : "ghost"}
                        size="sm-multiline"
                        className="w-full justify-start"
                        aria-pressed={i === index}
                        onClick={() => select(i)}
                      >
                        <span className="text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                        <span className="min-w-0 flex-1 text-start wrap-anywhere">
                          {pdfName(item.name)}
                        </span>
                        <span
                          className={
                            "text-xs tabular-nums " +
                            (item.parts.length ? "text-muted-foreground" : "text-destructive")
                          }
                        >
                          {item.parts.length}
                        </span>
                      </Button>
                    </li>
                  ))}
                </ol>
              </div>
              <div className="min-w-0 space-y-4 p-4">
                <div className="flex flex-wrap items-end gap-3">
                  <label className="min-w-36 flex-1 space-y-1 text-xs font-medium">
                    <span>{gt("PDF filename")}</span>
                    <Input
                      aria-label={gt("PDF filename")}
                      maxLength={120}
                      value={file.name}
                      onChange={(event) => edit({ name: event.currentTarget.value })}
                    />
                  </label>
                  <div className="w-40 max-w-full">
                    <Limit
                      label={gt("This PDF (MB)")}
                      value={file.limit}
                      update={(limit) => edit({ limit })}
                    />
                  </div>
                  {draft.files.length > 1 && (
                    <Button
                      size="icon-sm"
                      variant="ghost-destructive"
                      aria-label={gt("Remove PDF")}
                      onClick={() =>
                        change(
                          { ...draft, files: draft.files.filter((_, i) => i !== index) },
                          Math.max(0, index - 1),
                        )
                      }
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
                {draft.files.length > 1 && file.limit && (
                  <Button
                    variant="link"
                    size="sm-multiline"
                    onClick={() =>
                      change({
                        ...draft,
                        files: draft.files.map((f) => ({ ...f, limit: file.limit })),
                      })
                    }
                  >
                    {gt("Apply this limit to each PDF")}
                  </Button>
                )}
                <PackageParts
                  key={file.uid}
                  applicationId={applicationId}
                  sources={sources}
                  parts={file.parts}
                  update={(parts) => edit({ parts })}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-4">
              <div className="w-48 max-w-full">
                <Limit
                  label={gt("All PDFs combined (MB)")}
                  value={draft.limit}
                  update={(limit) => change({ ...draft, limit })}
                />
              </div>
              <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={draft.compact}
                  onCheckedChange={(compact) => change({ ...draft, compact })}
                />
                {gt("Compress even without a limit")}
              </label>
              <Button
                className="ms-auto"
                disabled={!!issue || alreadyBuilt || busy}
                onClick={() => void build()}
              >
                {busy ? <Spinner /> : <ArrowDownToLine />}
                {alreadyBuilt ? gt("Created") : gt("Create PDFs")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {gt(
                "Leave limits blank if the portal has none. Images are compressed only as needed. Check readability before uploading.",
              )}
            </p>
            {!saved && (
              <p role="alert" className="text-sm text-destructive">
                {messages.storage}
              </p>
            )}
            {issue && (
              <div className="flex flex-wrap items-center gap-2 text-sm text-destructive">
                <p role="alert">
                  {unavailable
                    ? gt("Remove unavailable documents or choose a new layout.")
                    : messages[issue]}
                </p>
                {issue === "conflict" && !unavailable && (
                  <Button size="sm" variant="outline" onClick={refresh}>
                    <RotateCcw />
                    {gt("Use current versions")}
                  </Button>
                )}
              </div>
            )}
            {oversize && (
              <div role="alert" className="space-y-3 rounded-xl border p-4">
                <p className="text-sm text-destructive">
                  {gt(
                    "Still too large after compression. Remove pages, split the PDF or adjust the limits. Earlier downloads are unchanged.",
                  )}
                </p>
                <PackageSizes plan={plan} files={oversize} />
              </div>
            )}
          </fieldset>
        )
      )}
      {error && error !== issue && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          {messages[error]}
          <Button variant="outline" size="sm" onClick={() => void reload()}>
            {gt("Reload")}
          </Button>
        </div>
      )}
      <div ref={results} className="scroll-mt-3">
        <PackageResults
          applicationId={applicationId}
          history={history}
          more={state.more}
          sources={sources}
          load={() => void reload(true)}
          reuse={(plan) => {
            change(toDraft(plan), 0);
            builder.current?.scrollIntoView({ block: "start" });
          }}
        />
      </div>
    </section>
  );
}

export default function ApplicationPackage({ applicationId }: { applicationId: string }) {
  const gt = useGT();
  const [initial, setInitial] = useState<State | null>();
  const [query, retry] = useState({ action: "list" as const, applicationId, before: null });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- load metadata on entry, abort on application change
  useEffect(() => {
    const controller = new AbortController();
    void requestPackage(query, controller.signal).then((result) => {
      if (!controller.signal.aborted) setInitial(result.type === "state" ? result : null);
    });
    return () => controller.abort();
  }, [query]);
  if (initial === null)
    return (
      <Button
        variant="outline"
        onClick={() => {
          setInitial(undefined);
          retry({ ...query });
        }}
      >
        {gt("Try again")}
      </Button>
    );
  return initial ? <Builder applicationId={applicationId} initial={initial} /> : <Spinner />;
}
