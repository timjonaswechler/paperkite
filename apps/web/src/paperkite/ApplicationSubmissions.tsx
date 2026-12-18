import { pdfName, type PackageRecord } from "@paperkite/contracts/packages";
import {
  validSubmissionDate,
  maxSubmissionFiles,
  type SubmissionDetails,
  type SubmissionRecord,
  type SubmissionResult,
} from "@paperkite/contracts/submissions";
import * as Equal from "effect/Equal";
import { useGT } from "gt-react";
import { Download, PencilIcon, Plus } from "lucide-react";
import { useEffect, useImperativeHandle, useState, type Ref } from "react";
import { Button } from "../components/ui/button";
import { Checkbox } from "../components/ui/checkbox";
import { Input } from "../components/ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../components/ui/select";
import { Spinner } from "../components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { randomUUID } from "../lib/utils";
import { downloadPdf } from "./documents/packageDownload";
import { requestPackage } from "./documents/packageApi";
import { sourceTitle } from "./documents/packageDraft";
import { useDiscardGuard } from "./documents/useDiscardGuard";
import { requestSubmission } from "./submissionApi";

function today() {
  const date = new Date();
  return [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function useChannelLabels() {
  const gt = useGT();
  return {
    portal: gt("Application portal"),
    email: gt("Email"),
    post: gt("Post", { $context: "submission channel, postal mail" }),
    personal: gt("In person"),
    other: gt("Other", { $context: "submission channel" }),
  };
}

function PdfDescription({ record, index }: { record: PackageRecord; index: number }) {
  const gt = useGT();
  const output = record.plan.outputs[index]!;
  return (
    <span className="min-w-0 space-y-1 text-sm wrap-anywhere">
      <span className="block font-medium">{pdfName(output.name)}</span>
      <span className="block text-xs text-muted-foreground">
        {gt("Created {date}", { date: new Date(record.created).toLocaleString() })}
      </span>
      <span className="block text-xs text-muted-foreground">
        {output.parts
          .map((part) => {
            const source = record.sources.find((s) => s.key === part.key);
            const name = source ? sourceTitle(source, gt) : gt("Source unavailable");
            const revision =
              source?.size === null
                ? " · " + gt("Revision {number}", { number: part.version })
                : "";
            const pages = part.pages ? " · " + gt("Pages {pages}", { pages: part.pages }) : "";
            return name + revision + pages;
          })
          .join("  /  ")}
      </span>
    </span>
  );
}

function SavedPdf({
  applicationId,
  record,
  index,
}: {
  applicationId: string;
  record: PackageRecord;
  index: number;
}) {
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function load() {
    setBusy(true);
    setFailed(false);
    try {
      const result = await requestPackage({ action: "read", applicationId, id: record.id, index });
      if (result.type !== "pdf") setFailed(true);
      else downloadPdf(pdfName(record.plan.outputs[index]!.name), result.data);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <li className="space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-40 flex-1">
          <PdfDescription record={record} index={index} />
        </div>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void load()}>
          {busy ? <Spinner /> : <Download />}
          {gt("Download PDF")}
        </Button>
      </div>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {gt("Could not load this attachment.")}
        </p>
      )}
    </li>
  );
}

type SubmissionState = Extract<SubmissionResult, { type: "state" }>;

type Draft = {
  date: string;
  channel: SubmissionDetails["channel"] | null;
  mode: SubmissionDetails["documents"]["mode"];
  files: Extract<SubmissionDetails["documents"], { mode: "pdfs" }>["files"];
};
function SubmissionEditor({
  applicationId,
  initial,
  state,
  discardRef,
  onClose,
}: {
  applicationId: string;
  initial: SubmissionRecord | null;
  state: SubmissionState;
  discardRef: Ref<() => void>;
  onClose: () => void;
}) {
  const gt = useGT();
  const channels = useChannelLabels();
  const [original] = useState<Draft>(() => ({
    date: initial?.date ?? today(),
    channel: initial?.channel ?? null,
    mode: initial?.documents.mode ?? "pdfs",
    files: initial?.documents.mode === "pdfs" ? initial.documents.files : [],
  }));
  const [draft, setDraft] = useState(original);
  const [id] = useState(() => initial?.id ?? randomUUID());
  const position = initial?.position ?? state.entries.length;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Extract<SubmissionResult, { type: "error" }>["reason"] | null>(
    null,
  );
  const [attempted, setAttempted] = useState(false);
  const [history, setHistory] = useState<readonly PackageRecord[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [packageError, setPackageError] = useState(false);
  const [query, setQuery] = useState({ applicationId, before: null as string | null });
  const { guard, confirmation } = useDiscardGuard();
  const { mode, files } = draft;
  const changed =
    attempted ||
    mode !== original.mode ||
    draft.date !== original.date ||
    draft.channel !== original.channel ||
    (mode === "pdfs" && !Equal.equals(files, original.files));
  useImperativeHandle(
    changed || busy ? discardRef : null,
    () => () => {
      setDraft(original);
      setAttempted(false);
      onClose();
    },
    [original, onClose],
  );
  // Keep the PDF being corrected visible even if it is older than the first page.
  const packages = [
    ...history,
    ...state.packages.filter(
      (record) =>
        initial?.documents.mode === "pdfs" &&
        initial.documents.files.some((file) => file.packageId === record.id) &&
        !history.some((p) => p.id === record.id),
    ),
  ];
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetch one page of immutable metadata, aborting on application change
  useEffect(() => {
    const controller = new AbortController();
    void requestPackage({ action: "list", ...query }, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.type === "state") {
        setHistory((previous) => [...previous, ...result.history]);
        setMore(result.more);
      } else setPackageError(true);
      setLoading(false);
    });
    return () => controller.abort();
  }, [query]);
  function loadPage(before: string | null) {
    setLoading(true);
    setPackageError(false);
    setQuery({ applicationId, before });
  }
  const validDate = validSubmissionDate(draft.date) && draft.date <= today();
  const validOrder =
    position === 0
      ? state.entries.every((entry) => entry.position === 0 || entry.date >= draft.date)
      : !!state.entries[0] && state.entries[0].date <= draft.date;
  const valid = validDate && validOrder && draft.channel && (mode !== "pdfs" || files.length > 0);
  async function save() {
    if (!valid || busy || !draft.channel || error === "conflict") return;
    setBusy(true);
    setAttempted(true);
    setError(null);
    const result = await requestSubmission({
      action: "save",
      applicationId,
      id,
      position,
      utcOffsetMinutes: -new Date().getTimezoneOffset(),
      revision: initial?.revision ?? 0,
      date: draft.date,
      channel: draft.channel,
      documents: mode === "pdfs" ? { mode, files } : { mode },
    });
    if (result.type === "saved") onClose();
    else setError(result.type === "error" ? result.reason : "storage");
    setBusy(false);
  }
  const modes = { pdfs: gt("Select PDFs"), none: gt("Without a file"), later: gt("Assign later") };
  function changeMode(value: string | null | undefined) {
    if (value === "pdfs" || value === "none" || value === "later")
      setDraft({ ...draft, mode: value });
  }
  const orderError = gt("A follow-up cannot be earlier than the original submission.");
  return (
    <form
      className="@container/submission space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {confirmation}
      <h4 className="font-medium">
        {initial
          ? position === 0
            ? gt("Edit submission")
            : gt("Edit additional submission")
          : position === 0
            ? gt("Record submission")
            : gt("Record additional submission")}
      </h4>
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <div className="grid gap-3 @min-[26rem]/submission:grid-cols-2">
          <label className="grid gap-2">
            {gt("Submitted on")}
            <Input
              type="date"
              required
              max={today()}
              value={draft.date}
              onChange={(event) => setDraft({ ...draft, date: event.target.value })}
            />
          </label>
          <div className="grid min-w-0 gap-2">
            <span>{gt("Submission channel")}</span>
            <Select
              value={draft.channel}
              onValueChange={(channel) => {
                if (channel) setDraft({ ...draft, channel });
              }}
            >
              <SelectTrigger aria-label={gt("Submission channel")}>
                {draft.channel ? channels[draft.channel] : gt("Please select")}
              </SelectTrigger>
              <SelectPopup>
                {Object.entries(channels).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        </div>
        {!validDate && (
          <p role="alert" className="text-sm text-destructive">
            {gt("Choose a valid date no later than today.")}
          </p>
        )}
        {validDate && !validOrder && (
          <p role="alert" className="text-sm text-destructive">
            {orderError}
          </p>
        )}
        <fieldset className="min-w-0 space-y-3">
          <legend className="mb-2 font-medium">{gt("Submitted documents")}</legend>
          <div className="grid @min-[29rem]/submission:hidden">
            <Select value={mode} onValueChange={changeMode}>
              <SelectTrigger aria-label={gt("Submitted documents")}>{modes[mode]}</SelectTrigger>
              <SelectPopup>
                {Object.entries(modes).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
          <div className="hidden @min-[29rem]/submission:block">
            <ToggleGroup
              className="max-w-full flex-wrap"
              aria-label={gt("Submitted documents")}
              value={[mode]}
              onValueChange={(values) => changeMode(values[0])}
            >
              {Object.entries(modes).map(([key, label]) => (
                <ToggleGroupItem key={key} value={key}>
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          {mode === "none" ? (
            <p className="text-xs text-muted-foreground">
              {gt("No file was submitted, for example when using a portal form.")}
            </p>
          ) : mode === "later" ? (
            <p className="text-xs text-muted-foreground">
              {gt("The submitted files have not been identified yet.")}
            </p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {gt(
                  "Select only the PDFs you actually submitted. Nothing is selected automatically.",
                )}
              </p>
              {packages.length === 0 ? (
                !packageError &&
                !loading && (
                  <p className="text-sm text-muted-foreground">
                    {gt("No completed packages for this application yet.")}
                  </p>
                )
              ) : (
                <ul className="max-h-96 space-y-3 overflow-y-auto rounded-lg border p-3">
                  {packages.flatMap((record) =>
                    record.plan.outputs.map((output, index) => {
                      const checked = files.some(
                        (f) => f.packageId === record.id && f.index === index,
                      );
                      return (
                        <li key={record.id + ":" + output.name}>
                          <label className="flex cursor-pointer items-start gap-3">
                            <Checkbox
                              checked={checked}
                              disabled={busy || (!checked && files.length >= maxSubmissionFiles)}
                              onCheckedChange={(include) =>
                                setDraft({
                                  ...draft,
                                  files: include
                                    ? [...files, { packageId: record.id, index }]
                                    : files.filter(
                                        (f) => f.packageId !== record.id || f.index !== index,
                                      ),
                                })
                              }
                            />
                            <PdfDescription record={record} index={index} />
                          </label>
                        </li>
                      );
                    }),
                  )}
                </ul>
              )}
              {files.length === maxSubmissionFiles && (
                <p className="text-xs text-muted-foreground">
                  {gt("You can select up to {count} PDFs.", { count: maxSubmissionFiles })}
                </p>
              )}
              {loading ? (
                <Spinner />
              ) : packageError ? (
                <div role="alert" className="space-y-2">
                  <p>{gt("Could not load application packages.")}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => loadPage(query.before)}
                  >
                    {gt("Try again")}
                  </Button>
                </div>
              ) : (
                more && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => loadPage(history.at(-1)!.id)}
                  >
                    {gt("Load more")}
                  </Button>
                )
              )}
            </>
          )}
        </fieldset>
      </fieldset>
      <p className="text-xs text-muted-foreground">{gt("Paperkite sends nothing.")}</p>
      {error && (
        <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>
            {
              {
                conflict: gt(
                  "This submission changed in another tab. Your unsaved details are still here. Cancel and reopen the entry to use the saved version.",
                ),
                storage: gt(
                  "Could not confirm the save. Your details are still here. Try again with the same details.",
                ),
                references: gt(
                  "Check the selected PDFs. Only completed packages from this application can be used.",
                ),
                date: gt("Choose a valid date no later than today."),
                order: orderError,
              }[error]
            }
          </p>
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => guard(changed, onClose)}
        >
          {initial || changed || position > 0 ? gt("Cancel") : gt("Skip")}
        </Button>
        <Button type="submit" disabled={!valid || busy || error === "conflict"}>
          {busy && <Spinner />}
          {position === 0 ? gt("Save submission") : gt("Save additional submission")}
        </Button>
      </div>
    </form>
  );
}

export function ApplicationSubmissions({
  applicationId,
  discardRef,
  requested = false,
  onRequestHandled,
}: {
  applicationId: string;
  discardRef: Ref<() => void>;
  requested?: boolean;
  onRequestHandled?: () => void;
}) {
  const gt = useGT();
  const channels = useChannelLabels();
  const [state, setState] = useState<SubmissionState | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState({ applicationId });
  const [editor, setEditor] = useState<SubmissionRecord | null | undefined>();
  function reload() {
    setFailed(false);
    setState(null);
    setEditor(undefined);
    setQuery({ applicationId });
  }
  if (requested && state?.entries.length === 0 && editor === undefined) setEditor(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- acknowledge the transient toast only after its target overview has mounted
  useEffect(() => {
    if (requested && (state || failed)) onRequestHandled?.();
  }, [requested, state, failed, onRequestHandled]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- read submission entries and their immutable manifests on application entry or after a save
  useEffect(() => {
    const controller = new AbortController();
    void requestSubmission(
      { action: "list", applicationId: query.applicationId },
      controller.signal,
    ).then((result) => {
      if (controller.signal.aborted) return;
      if (result.type === "state") {
        setState(result);
        setFailed(false);
      } else setFailed(true);
    });
    return () => controller.abort();
  }, [query]);
  return (
    <div className="space-y-4 border-t pt-4">
      {editor !== undefined && state ? (
        <SubmissionEditor
          key={editor?.id ?? "new"}
          applicationId={applicationId}
          initial={editor}
          state={state}
          discardRef={discardRef}
          onClose={reload}
        />
      ) : (
        <>
          {state?.entries.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-40 flex-1 space-y-1">
                <h4 className="font-medium">
                  {gt("Submission", { $context: "application submission record" })}
                </h4>
                <p className="text-xs text-muted-foreground">
                  {gt(
                    "You can record when and how you submitted this application. This is optional.",
                  )}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setEditor(null)}>
                {gt("Record submission")}
              </Button>
            </div>
          )}
          {state?.entries.map((entry) => (
            <div key={entry.id} className="space-y-3 border-t pt-3 first:border-t-0 first:pt-0">
              <div className="flex items-center justify-between gap-2">
                <h4 className="min-w-0 font-medium wrap-anywhere">
                  {entry.position === 0
                    ? gt("Submission", { $context: "application submission record" })
                    : gt("Additional submission")}{" "}
                  ·{" "}
                  <time dateTime={entry.date}>
                    {new Date(entry.date + "T12:00:00").toLocaleDateString()}
                  </time>{" "}
                  · {channels[entry.channel]}
                </h4>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={
                    entry.position === 0 ? gt("Edit submission") : gt("Edit additional submission")
                  }
                  onClick={() => setEditor(entry)}
                >
                  <PencilIcon />
                </Button>
              </div>
              {entry.documents.mode === "pdfs" ? (
                <ul className="space-y-3">
                  {entry.documents.files.map((file) => {
                    const record = state.packages.find((p) => p.id === file.packageId);
                    return record ? (
                      <SavedPdf
                        key={file.packageId + ":" + file.index}
                        applicationId={applicationId}
                        record={record}
                        index={file.index}
                      />
                    ) : null;
                  })}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {entry.documents.mode === "none"
                    ? gt("No file submitted")
                    : gt("Submitted files: not yet assigned")}
                </p>
              )}
            </div>
          ))}
          {state && state.entries.length > 0 && (
            <Button size="sm" variant="outline" onClick={() => setEditor(null)}>
              <Plus />
              {gt("Record additional submission")}
            </Button>
          )}
        </>
      )}
      {failed ? (
        <div role="alert" className="space-y-2">
          <p className="text-sm text-destructive">{gt("Could not load submissions.")}</p>
          <Button size="sm" variant="outline" onClick={reload}>
            {gt("Try again")}
          </Button>
        </div>
      ) : (
        !state && <Spinner />
      )}
    </div>
  );
}
