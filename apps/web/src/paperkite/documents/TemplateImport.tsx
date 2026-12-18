import { useDiscardGuard } from "./useDiscardGuard";
import type {
  DocumentKind,
  DocumentRequest,
  ImportDraft,
  ImportSession,
  DocumentResult,
  Library,
  Mapping,
  Template,
} from "@paperkite/contracts/documents";
import { checkMappings, defaultFields, isProfile } from "@paperkite/core/Documents";
import { Base64 } from "effect/encoding";
import { useGT } from "gt-react";
import { FileUp, PenLine, History, Plus, ScanText, X } from "lucide-react";
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import { SettingsPageContainer, SettingsSection } from "../../components/settings/settingsLayout";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../components/ui/dialog";
import { requestDocument } from "./documentApi";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../../components/ui/select";
import { Input } from "../../components/ui/input";
import { Spinner } from "../../components/ui/spinner";
import { Textarea } from "../../components/ui/textarea";
import { cn, randomUUID } from "../../lib/utils";
import { FieldsForm, Pdf, SourceSelect, useDocumentActions, useFieldLabels } from "./Controls";
import { DocumentDropZone, DocumentFileButton, DocumentUploadRow } from "./DocumentDropZone";
import { isAddress } from "./ApplicantAddress";
import { ProfileEditor } from "./ProfileEditor";
import { SignatureInput } from "./SignatureInput";
import { TemplateBuild } from "./TemplateBuild";
import { TemplateVersions, VersionReview, useVersionLabel } from "./TemplateVersions";

import { CoverLetterSettings, DocumentAnalysisRow } from "./DocumentAnalysisRow";
import { TemplateCatalog } from "./TemplateCatalog";
import { FieldDetectionHelp, type DetectionIssue } from "./FieldDetectionHelp";

type DraftMapping = Mapping & { uid: string };
const identify = (items: readonly Mapping[]) =>
  items.map((item) => ({ ...item, uid: randomUUID() }));

function FieldAssignments({
  headingRef,
  all,
  toggle,
  segments,
  mappings,
  change,
}: {
  headingRef: Ref<HTMLHeadingElement>;
  all: boolean;
  toggle: () => void;
  segments: readonly string[];
  mappings: readonly DraftMapping[];
  change: (next: readonly DraftMapping[]) => void;
}) {
  const gt = useGT();
  const labels = useFieldLabels();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 ref={headingRef} tabIndex={-1} className="font-medium">
          {gt("Editable fields ({count})", { count: mappings.length })}
        </h3>
        <Button variant="ghost" size="sm" onClick={toggle}>
          {all ? gt("Assigned only") : gt("Show all text")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {gt(
          "Choose a passage and keep the exact words to replace. Unassigned text stays fixed. Use the same source for repeated entries.",
        )}
      </p>
      {Array.from(segments.entries()).map(([index, segment]) => {
        const selected = mappings.filter((m) => m.index === index);
        if (!all && !selected.length) return null;
        return (
          <section key={index} className="space-y-2 rounded-lg border p-3">
            <div className="flex items-start gap-2">
              <p className="min-w-0 flex-1 text-sm whitespace-pre-wrap wrap-anywhere">{segment}</p>
              <Button
                size="icon-sm"
                variant="outline"
                disabled={mappings.length >= 160}
                aria-label={gt("Add field")}
                onClick={() =>
                  change([
                    ...mappings,
                    {
                      uid: randomUUID(),
                      index,
                      match: segment.trim(),
                      source: "text",
                      label: gt("Text {number}", { number: mappings.length + 1 }),
                    },
                  ])
                }
              >
                <Plus />
              </Button>
            </div>
            {selected.map((m) => {
              const update = (patch: Partial<Mapping>) =>
                change(mappings.map((old) => (old === m ? { ...old, ...patch } : old)));
              return (
                <div key={m.uid} className="grid gap-2 border-t pt-2">
                  <div className="flex gap-2">
                    <SourceSelect
                      source={m.source}
                      onSelect={(source) =>
                        update({ source, label: source === "text" ? m.label : labels[source] })
                      }
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={gt("Remove field")}
                      onClick={() => change(mappings.filter((old) => old !== m))}
                    >
                      <X />
                    </Button>
                  </div>
                  <label className="grid gap-1 text-xs">
                    {gt("Field label")}
                    <Input
                      maxLength={120}
                      value={m.label}
                      onChange={(event) => update({ label: event.target.value })}
                    />
                  </label>
                  <label className="grid gap-1 text-xs">
                    {gt("Text to replace")}
                    <Textarea
                      rows={1}
                      maxLength={8000}
                      value={m.match}
                      onChange={(event) => update({ match: event.target.value })}
                    />
                  </label>
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
// Coalesce rapid keystrokes while preserving the server's optimistic revision order.
function draftWriter(
  session: ImportSession,
  status: (value: "saving" | "saved" | "failed") => void,
) {
  let revision = session.revision;
  let next: ImportDraft | null = null;
  let running = false;
  async function write(draft: ImportDraft) {
    next = draft;
    if (running) return;
    running = true;
    status("saving");
    while (next) {
      const value: ImportDraft = next;
      next = null;
      const result = await requestDocument({
        action: "editImport",
        id: session.id,
        revision,
        draft: value,
      });
      if (result.type !== "saved") {
        running = false;
        status("failed");
        return;
      }
      revision++;
    }
    running = false;
    status("saved");
  }
  return {
    write,
    ticket: () => ({ id: session.id, revision }),
    checked: () => {
      revision++;
    },
  };
}

const templateAccept = ".docx,.odt,.tex,.zip";

function TemplateFileInput({
  children,
  label,
  disabled,
  loading,
  title,
  onFiles,
}: {
  children?: ReactNode;
  label: string;
  disabled: boolean;
  loading: boolean;
  title?: string;
  onFiles: (files: File[]) => void;
}) {
  const gt = useGT();
  return (
    <DocumentDropZone
      disabled={disabled}
      onFiles={onFiles}
      className={cn(
        "min-w-0 flex-auto justify-center gap-x-3 gap-y-1 px-3",
        children ? "py-10" : "py-2",
      )}
    >
      {children}
      <DocumentFileButton
        title={title}
        size="multiline"
        accept={templateAccept}
        disabled={disabled}
        onFiles={onFiles}
      >
        {loading ? <Spinner /> : <FileUp />}
        <span className="wrap-anywhere">{label}</span>
      </DocumentFileButton>
      <span className="text-xs text-muted-foreground">{gt("or drop a file here")}</span>
    </DocumentDropZone>
  );
}

function TemplateEditor({
  kind,
  data,
  onSaved,
  onCancel,
  onSession,
  read,
  reading,
  readError,
  lock,
  setFailed,
  guard,
}: {
  kind: DocumentKind;
  data: ImportSession;
  onSaved: (item: Template) => void;
  onCancel: () => void;
  onSession: (session: ImportSession) => void;
  read: (files: File[], ticket: { id: string; revision: number }) => Promise<void>;
  reading: boolean;
  readError: string;
  lock: (blocked: boolean) => void;
  setFailed: (value: boolean) => void;
  guard: ReturnType<typeof useDiscardGuard>["guard"];
}) {
  const gt = useGT();
  const { run, busy, error, setError } = useDocumentActions();
  const [draft, setDraft] = useState(data.draft);
  const [mappings, setMappings] = useState<readonly DraftMapping[]>(() =>
    identify(data.draft.mappings),
  );
  const [status, setStatus] = useState<"saving" | "saved" | "failed">("saved");
  const [writer] = useState(() =>
    draftWriter(data, (value) => {
      setStatus(value);
      setFailed(value === "failed");
      lock(value === "saving");
    }),
  );
  const [proof, setProof] = useState(data.proof);
  const [compared, setCompared] = useState(false);
  const [preview, setPreview] = useState<string | null>();
  const [missing, setMissing] = useState(data.missing);
  const [remove, setRemove] = useState(false);
  const [detectionIssue, setDetectionIssue] = useState<DetectionIssue | null>(null);
  const [showAll, setShowAll] = useState(mappings.length === 0);
  const fieldsHeading = useRef<HTMLHeadingElement>(null);
  const [previewQuery, setPreviewQuery] = useState({
    action: "previewImport" as const,
    id: data.id,
    revision: data.revision,
  });
  const unresolved = !data.segments.length;
  const blocked = busy || reading || status === "saving";
  const stale = draft.profile !== null && data.profile.revision !== draft.profile.revision;
  const valid = checkMappings(data.segments, mappings);
  const writeDraft = (value: ImportDraft) => {
    setError("");
    setCompared(false);
    setProof(null);
    setDraft(value);
    void writer.write(value);
  };
  const update = (patch: Partial<ImportDraft>) => writeDraft({ ...draft, ...patch });
  const assign = (items: readonly DraftMapping[]) => {
    setMappings(items);
    update({
      mappings: items
        .map(({ index, match, label, source }) => ({ index, match, label, source }))
        .toSorted((a, b) => a.index - b.index),
    });
  };
  const prepare = (reset = false) => {
    setDetectionIssue(null);
    const previous = reset ? data.profile : (draft.profile ?? data.profile);
    const imported = defaultFields(draft.mappings).filter((f) => isProfile(f.key));
    update({
      name: draft.name.trim(),
      reviewing: true,
      profile: {
        revision: previous.revision,
        fields: [
          ...previous.fields,
          ...imported.filter(
            (f) =>
              !previous.fields.some(
                (old) => old.key === f.key || (f.key === "address" && isAddress(old.key)),
              ),
          ),
        ],
      },
    });
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetch the original PDF once per upload or explicit retry and abort on close
  useEffect(() => {
    if (unresolved || proof) return;
    const controller = new AbortController();
    void requestDocument(previewQuery, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setPreview(result.type === "pdf" ? result.data : null);
      if (result.type === "question") setMissing(result.missing);
      if (result.type === "pdf") setMissing([]);
    });
    return () => controller.abort();
  }, [unresolved, proof, previewQuery]);
  const execute = async (request: DocumentRequest) => {
    lock(true);
    const result = await run(request);
    lock(false);
    if (request.action === "analyze") {
      // A detection failure belongs beside the field controls, not in the file replacement flow.
      setError("");
      if (result.type === "analysis" && result.mappings.length) {
        setDetectionIssue(null);
        setShowAll(false);
        assign(identify(result.mappings));
      } else {
        setDetectionIssue(
          result.type === "analysis"
            ? "empty"
            : result.type === "error" && result.reason === "conflict"
              ? "conflict"
              : "failed",
        );
      }
      return;
    }
    if (result.type === "session") onSession(result);
    if (result.type === "approved") onSaved(result.template);
    if (result.type === "saved") onCancel();
    if (result.type === "question") setMissing(result.missing);
    if (result.type === "pdf") {
      writer.checked();
      setProof(result.data);
      setMissing([]);
    }
  };
  const replacement =
    !!data.baseId ||
    (unresolved ? !!missing.length : preview === null || !!missing.length || !!error);
  const pdf = proof ?? preview;
  const review = draft.reviewing && draft.profile;
  const needsSignature = mappings.some((m) => m.source === "signature");
  const sampleRequired = data.baseId && needsSignature && !data.baseHasSignature;
  const profileSignature = data.profile.fields.find((f) => f.key === "signature")?.signature;
  const missingSignature = sampleRequired
    ? !draft.signature
    : !!review &&
      needsSignature &&
      !review.fields.some((f) => f.key === "signature" && f.signature);
  const reload = () => void execute({ action: "resumeImport", id: data.id });
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {data.baseId
            ? proof
              ? gt("Compare versions")
              : gt("Create new version")
            : proof
              ? gt("Check the filled PDF")
              : review
                ? gt("Review your profile")
                : gt("Create a template")}
        </DialogTitle>
        <DialogDescription>
          {data.baseId
            ? gt(
                "Shared fields use the previous example values. New fields use the text in the file. Your profile and applications stay unchanged.",
              )
            : proof
              ? gt("Approve this version or go back to edit the fields.")
              : review
                ? gt("Existing values are kept. Changes here apply to future documents.")
                : gt("Choose which parts of the original can change for each application.")}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="mb-4 space-y-3 text-sm">
          {data.files.length > 0 && (
            <details className="rounded-lg border px-3 py-2">
              <summary className="cursor-pointer">
                {gt("Files")} ({data.files.length}){" "}
                {data.main && <span className="ml-2 font-mono">{data.main}</span>}
              </summary>
              <ul className="mt-2 max-h-40 overflow-auto font-mono text-xs wrap-anywhere">
                {data.files.map((path) => (
                  <li key={path} className={path === data.main ? "font-bold" : ""}>
                    {path}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {data.roots.length > 1 && !proof && (
            <label className="grid gap-1.5 font-medium">
              {gt("Main LaTeX file")}
              <Select
                value={data.main}
                disabled={blocked || status === "failed"}
                onValueChange={(main) => {
                  if (main && main !== data.main)
                    void execute({ action: "selectRoot", ...writer.ticket(), main });
                }}
              >
                <SelectTrigger aria-label={gt("Main LaTeX file")}>
                  {data.main ?? gt("Choose file")}
                </SelectTrigger>
                <SelectPopup>
                  {data.roots.map((path) => (
                    <SelectItem key={path} value={path}>
                      {path}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </label>
          )}
          {data.unavailableFonts === null ? (
            <p role="alert">
              {gt("Could not check the installed fonts. Check the lettering in the PDF.")}
            </p>
          ) : (
            data.unavailableFonts.length > 0 && (
              <p role="alert" className="wrap-anywhere">
                {gt(
                  "The renderer may substitute these missing fonts: {fonts}. Check the PDF before approval.",
                  { fonts: data.unavailableFonts.join(", ") },
                )}
              </p>
            )
          )}
          {!!missing.length && (
            <div role="alert" className="text-destructive">
              {gt("Missing files or fonts")}
              <ul className="max-h-40 overflow-auto font-mono wrap-anywhere">
                {missing.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </div>
          )}
          {!proof && (
            <TemplateBuild
              data={data}
              missing={missing}
              blocked={blocked || status === "failed"}
              submit={(action) => void execute({ ...action, ...writer.ticket() })}
            />
          )}
          {!proof && (replacement || (!!data.main && data.roots.length > 1)) && (
            <p className="text-xs text-muted-foreground">
              {gt(
                "A replacement keeps your assignments only if every match is unique. Changing the main file resets them.",
              )}
            </p>
          )}
          {!proof && replacement && (
            <TemplateFileInput
              label={data.baseId ? gt("Upload revised file") : gt("Upload corrected file")}
              disabled={blocked || status === "failed"}
              loading={reading}
              onFiles={(files) => void read(files, writer.ticket())}
            />
          )}
          {stale && (
            <div role="alert" className="space-y-2">
              <p>
                {gt("This document or profile changed in another window. Reload before saving.")}
              </p>
              <Button variant="outline" disabled={blocked} onClick={() => prepare(true)}>
                {gt("Use current profile")}
              </Button>
            </div>
          )}
        </div>
        {!unresolved && (
          <div
            className={
              proof ? "" : "grid items-start gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
            }
          >
            {!proof && (
              <fieldset disabled={busy || reading || stale} className="grid min-w-0 gap-4 text-sm">
                {review ? (
                  <FieldsForm
                    needsSignature={needsSignature}
                    fields={review.fields}
                    onChange={(fields) => update({ profile: { ...review, fields } })}
                    profile
                  />
                ) : (
                  <>
                    <label className="grid gap-1.5 font-medium">
                      {gt("Template name")}
                      <Input
                        maxLength={120}
                        value={draft.name}
                        onChange={(e) => update({ name: e.target.value })}
                      />
                    </label>
                    {data.analysis?.enabled !== false && (
                      <div className="space-y-2 rounded-lg bg-muted/50 p-3">
                        <Button
                          variant="outline"
                          disabled={blocked}
                          onClick={() =>
                            void execute({
                              action: "analyze",
                              kind,
                              segments: data.segments,
                              settingsRevision: data.analysis?.revision ?? 0,
                            })
                          }
                        >
                          <ScanText />
                          {gt("Detect fields with {model}", {
                            model: data.analysis?.selection?.model ?? "Codex",
                          })}
                        </Button>
                        <p className="text-xs text-muted-foreground">
                          {gt(
                            "Sends the extracted text to the selected model and replaces the field suggestions. Usage may incur charges. You can also assign fields manually.",
                          )}
                        </p>
                      </div>
                    )}
                    {detectionIssue && (
                      <FieldDetectionHelp
                        issue={detectionIssue}
                        kind={kind}
                        format={data.format}
                        onManual={() => {
                          setShowAll(true);
                          setDetectionIssue(null);
                          fieldsHeading.current?.focus();
                        }}
                        onReload={status === "saved" ? reload : undefined}
                      />
                    )}
                    {sampleRequired && (
                      <div className="grid gap-2">
                        <h3 className="font-medium">{gt("Sample signature")}</h3>
                        <SignatureInput
                          value={draft.signature}
                          required
                          onChange={(signature) => {
                            const { signature: _previous, ...rest } = draft;
                            writeDraft(signature ? { ...rest, signature } : rest);
                          }}
                        />
                        {profileSignature && profileSignature !== draft.signature && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => update({ signature: profileSignature })}
                          >
                            {gt("Use profile signature")}
                          </Button>
                        )}
                      </div>
                    )}
                    <FieldAssignments
                      headingRef={fieldsHeading}
                      all={showAll}
                      toggle={() => setShowAll(!showAll)}
                      segments={data.segments}
                      mappings={mappings}
                      change={assign}
                    />
                    {!valid && (
                      <p role="alert" className="text-destructive">
                        {gt(
                          "Each passage must match once, without overlapping another field. Give every field a label.",
                        )}
                      </p>
                    )}
                  </>
                )}
              </fieldset>
            )}
            <div className="min-w-0 md:sticky md:top-0">
              {data.baseId && proof ? (
                <VersionReview
                  baseId={data.baseId}
                  proof={proof}
                  title={gt("Draft")}
                  mappings={draft.mappings}
                  onCompared={setCompared}
                />
              ) : pdf ? (
                <Pdf key={proof ? "proof" : "original"} data={pdf} title={draft.name} />
              ) : pdf === undefined ? (
                <Spinner />
              ) : (
                <div className="space-y-2 text-sm text-muted-foreground">
                  <p>
                    {gt(
                      "No PDF preview available. Check that the file is self-contained and the renderer is installed.",
                    )}
                  </p>
                  <Button
                    variant="outline"
                    disabled={blocked}
                    onClick={() => {
                      setPreview(undefined);
                      setPreviewQuery({ action: "previewImport", ...writer.ticket() });
                    }}
                  >
                    {gt("Try again")}
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </DialogPanel>
      <DialogFooter className="flex-row flex-wrap items-center justify-end">
        {(error || readError || status === "failed") && (
          <div role="alert" className="w-full text-sm text-destructive">
            {error || readError || gt("Could not read or save the document. Please try again.")}
            <Button
              variant="ghost"
              size="sm"
              disabled={blocked}
              onClick={() => guard(status === "failed", reload)}
            >
              {gt("Reload")}
            </Button>
            {status === "failed" && (
              <Button variant="ghost" size="sm" disabled={blocked} onClick={() => update({})}>
                {gt("Try again")}
              </Button>
            )}
          </div>
        )}
        {remove ? (
          <>
            <p className="mr-auto text-sm">{gt("Delete this import and its uploaded file?")}</p>
            <Button variant="outline" disabled={blocked} onClick={() => setRemove(false)}>
              {gt("Cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={blocked}
              onClick={() => void execute({ action: "discardImport", ...writer.ticket() })}
            >
              {gt("Delete")}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" disabled={blocked} onClick={() => setRemove(true)}>
              {gt("Delete")}
            </Button>
            <span className="mr-auto self-center text-xs text-muted-foreground" role="status">
              {status === "saving" ? gt("Saving…") : status === "saved" ? gt("Saved") : null}
            </span>
            {(reading || busy) && <Spinner />}
            <Button variant="outline" disabled={blocked || status === "failed"} onClick={onCancel}>
              {gt("Continue later")}
            </Button>
            {(review || (data.baseId && proof)) && (
              <Button
                variant="outline"
                disabled={blocked || stale}
                onClick={() => update({ reviewing: !data.baseId && !!proof })}
              >
                {gt("Back")}
              </Button>
            )}
            {!unresolved && (
              <Button
                disabled={
                  blocked ||
                  status === "failed" ||
                  stale ||
                  (!!data.baseId && !!proof && !compared) ||
                  (!!missing.length && (!!review || !!data.baseId)) ||
                  missingSignature ||
                  !draft.name.trim() ||
                  !mappings.length ||
                  !valid
                }
                onClick={() => {
                  if (proof)
                    void execute({
                      action: "approveImport",
                      ...writer.ticket(),
                      ...(data.baseId ? { comparedWith: data.baseId } : {}),
                    });
                  else if (review || data.baseId)
                    void execute({ action: "checkImport", ...writer.ticket() });
                  else prepare();
                }}
              >
                {data.baseId
                  ? proof
                    ? gt("Approve new version")
                    : gt("Check PDF")
                  : proof
                    ? gt("Save template and profile")
                    : review
                      ? gt("Check PDF")
                      : gt("Review profile")}
              </Button>
            )}
          </>
        )}
      </DialogFooter>
    </>
  );
}
export function TemplateImport({
  inSettings = false,
  children,
  kind,
  onSaved,
  selectedId,
}: {
  inSettings?: boolean;
  children?: ReactNode;
  kind: DocumentKind;
  selectedId?: string | undefined;
  onSaved?: ((template: Template) => void) | undefined;
}) {
  const gt = useGT();
  const versionLabel = useVersionLabel();
  const storageHint = gt(
    "Paperkite keeps the original file on this server after you approve the template.",
  );
  const [data, setData] = useState<ImportSession | null>(null);
  const [mount, setMount] = useState(0);
  const [listQuery, refreshList] = useState({ kind });
  const [catalog, setCatalog] = useState<Extract<DocumentResult, { type: "imports" }> | null>();
  const items = catalog?.items;
  const versions = catalog?.templates ?? [];
  const [selected, select] = useState<Template | null>(null);
  const [saved, setSaved] = useState("");
  const { busy, run, error, setError } = useDocumentActions();
  const [reading, setReading] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);
  const { guard, confirmation } = useDiscardGuard();
  const [failed, setFailed] = useState(false);
  const [locked, lock] = useState(false);
  const show = (session: ImportSession) => {
    setError("");
    setFailed(false);
    setData(session);
    setMount((n) => n + 1);
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refresh pending imports from the server on entry and after closing the editor
  useEffect(() => {
    if (data) return;
    const controller = new AbortController();
    void requestDocument({ action: "imports", kind: listQuery.kind }, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        setCatalog(result.type === "imports" ? result : null);
      },
    );
    return () => controller.abort();
  }, [listQuery, data]);
  const resume = async (id: string, verifyUpload = false) => {
    setSaved("");
    const response = await run({ action: "resumeImport", id });
    if (verifyUpload) {
      if (response.type === "error" && response.reason === "storage") {
        setUnconfirmed(id);
        setError(gt("The server did not confirm the upload."));
        return;
      }
      setUnconfirmed(null);
      if (response.type === "error" && response.reason === "conflict")
        setError(gt("No draft found. Choose the file again."));
    }
    if (response.type === "session") show(response);
    else refreshList({ kind });
  };
  const read = async (files: File[], ticket?: { id: string; revision: number }) => {
    setSaved("");
    const [file] = files;
    if (!file || files.length !== 1) {
      setError(gt("Import one file at a time."));
      return;
    }
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (
      (ext !== "docx" && ext !== "odt" && ext !== "tex" && ext !== "zip") ||
      !file.size ||
      file.size > (ext === "tex" ? 300000 : 5242880)
    ) {
      setError(
        gt("Choose a DOCX, ODT or LaTeX ZIP file up to 5 MiB, or a UTF-8 TEX file up to 300 KB."),
      );
      return;
    }
    setReading(true);
    const bytes = await file.arrayBuffer().catch(() => null);
    if (bytes) {
      const original = { format: ext, data: Base64.encode(new Uint8Array(bytes)) } as const;
      const name =
        file.name
          .slice(0, -ext.length - 1)
          .trim()
          .slice(0, 120) || ext;
      const request: DocumentRequest = ticket
        ? { action: "replaceImport", ...ticket, original }
        : { action: "beginImport", id: randomUUID(), kind, name, original };
      const response = await run(request);
      if (response.type === "session") show(response);
      else if (
        request.action === "beginImport" &&
        response.type === "error" &&
        response.reason === "storage"
      ) {
        // The server may have stored the original before its response was lost.
        await resume(request.id, true);
      }
    } else setError(gt("Could not read the file."));
    setReading(false);
  };
  const close = () => {
    setFailed(false);
    setData(null);
    select(null);
    setError("");
  };
  const disabled = busy || reading || !!data || !!selected || !!unconfirmed;
  const onFiles = (files: File[]) => void read(files);
  const versionsButton = versions.length > 0 && (
    <Button
      variant="outline"
      size="multiline"
      className="max-w-full"
      disabled={disabled}
      onClick={() => {
        setError("");
        select(versions.find((v) => v.id === selectedId) ?? versions[0]!);
      }}
    >
      <History />
      <span className="wrap-anywhere">
        {kind === "cv" ? gt("CV versions") : gt("Cover letter versions")}
      </span>
    </Button>
  );
  const notices = (catalog === null ||
    (!inSettings && !!items?.length) ||
    error ||
    saved ||
    unconfirmed) && (
    <div className="min-w-0 space-y-1">
      {catalog !== null ? (
        !inSettings &&
        items?.map((item) => (
          <div key={item.id}>
            <Button
              variant="ghost"
              size="sm"
              className="max-w-[min(100%,15rem)]"
              disabled={disabled}
              onClick={() => void resume(item.id)}
            >
              <span className="truncate">
                {gt("Resume {name}", { name: item.name || gt("Draft") })}
              </span>
            </Button>
          </div>
        ))
      ) : (
        <Button variant="ghost" size="sm" onClick={() => refreshList({ kind })}>
          {gt("Reload")}
        </Button>
      )}
      {!data && !selected && error && (
        <p className="max-w-sm text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
      {unconfirmed && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy || reading}
          onClick={() => void resume(unconfirmed, true)}
        >
          {gt("Check upload")}
        </Button>
      )}
      {saved && (
        <p className="text-xs text-muted-foreground wrap-anywhere" role="status">
          {gt("Saved {name}", { name: saved })}
        </p>
      )}
    </div>
  );
  return (
    <>
      {inSettings ? (
        <DocumentUploadRow
          id={kind === "cv" ? "template-cv" : "template-cover"}
          title={kind === "cv" ? gt("CV") : gt("Cover letter")}
          section
          description={storageHint}
          footer={kind === "cover" && <CoverLetterSettings />}
          disabled={disabled}
          loading={busy || reading}
          accept={templateAccept}
          onFiles={onFiles}
          status={notices}
        >
          {catalog ? (
            <TemplateCatalog
              kind={kind}
              catalog={catalog}
              disabled={disabled}
              onResume={(id) => void resume(id)}
              onVersions={select}
              onRefresh={() => {
                setSaved("");
                refreshList({ kind });
              }}
            />
          ) : catalog === undefined ? (
            <Spinner />
          ) : null}
        </DocumentUploadRow>
      ) : (
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <TemplateFileInput
              label={kind === "cv" ? gt("Import CV") : gt("Import cover letter")}
              title={storageHint}
              disabled={disabled}
              loading={busy || reading}
              onFiles={onFiles}
            >
              {children}
              {children && (
                <p className="mb-2 w-full text-center text-xs text-muted-foreground">
                  {storageHint}
                </p>
              )}
            </TemplateFileInput>
            {versionsButton}
          </div>
          {notices}
        </div>
      )}
      <Dialog
        open={data !== null || selected !== null}
        onOpenChange={(open) => {
          if (!open && !locked && !reading && !busy) guard(failed, close);
        }}
      >
        <DialogPopup className="max-w-6xl" bottomStickOnMobile={false}>
          {selected && !data && (
            <TemplateVersions
              versions={versions}
              selected={selected}
              onSelect={select}
              busy={busy}
              error={error}
              onRevise={async () => {
                setSaved("");
                const result = await run({
                  action: "reviseTemplate",
                  id: randomUUID(),
                  baseId: selected.id,
                });
                if (result.type === "session") show(result);
              }}
            />
          )}
          {data && (
            <TemplateEditor
              key={mount}
              kind={kind}
              data={data}
              onSession={show}
              lock={lock}
              setFailed={setFailed}
              guard={guard}
              read={read}
              reading={reading}
              readError={error}
              onCancel={close}
              onSaved={(template) => {
                close();
                setSaved(versionLabel(template));
                onSaved?.(template);
              }}
            />
          )}
          {confirmation}
        </DialogPopup>
      </Dialog>
    </>
  );
}

function SetupSignature() {
  const gt = useGT();
  const { run, busy, error } = useDocumentActions();
  const [profile, setProfile] = useState<Library["profile"] | null>(null);
  const open = async () => {
    const result = await run({ action: "library", kind: "cv", applicationId: null });
    if (result.type === "library") setProfile(result.library.profile);
  };
  return (
    <>
      <Button variant="outline" disabled={busy} onClick={() => void open()}>
        {busy ? <Spinner /> : <PenLine />}
        {gt("Signature")}
      </Button>
      {profile && (
        <ProfileEditor
          profile={profile}
          initialSection="signature"
          onClose={() => setProfile(null)}
          onSave={() => setProfile(null)}
        />
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}

export function DocumentSetup() {
  const gt = useGT();
  return (
    <section className="space-y-3 border-t py-5">
      <h2 className="font-medium">{gt("Document templates")}</h2>
      <p className="text-sm text-muted-foreground">
        {gt(
          "Each CV or cover letter needs its own template to create a PDF. You can import the template now or later.",
        )}{" "}
        {gt(
          "For LaTeX projects, upload a ZIP containing only the files you want to share on this server.",
        )}{" "}
        {gt("Paperkite keeps the original file on this server after you approve the template.")}
      </p>
      <div className="@container">
        <div className="grid grid-cols-1 gap-2 @min-[29rem]:grid-cols-2">
          <TemplateImport kind="cv" />
          <TemplateImport kind="cover" />
        </div>
      </div>
      <SetupSignature />
    </section>
  );
}

export function TemplateSettingsPanel() {
  const gt = useGT();
  return (
    <SettingsPageContainer searchTargetFallbacks={{ "document-templates": "template-cv" }}>
      <TemplateImport kind="cv" inSettings />
      <TemplateImport kind="cover" inSettings />
      <SettingsSection title={gt("For both document types")}>
        <DocumentAnalysisRow />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
