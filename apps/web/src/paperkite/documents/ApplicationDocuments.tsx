import { CoverDraft, type LetterProps } from "./CoverDraft";
import { useDiscardGuard } from "./useDiscardGuard";
import type { DocumentKind, Library, Snapshot, Template } from "@paperkite/contracts/documents";
import { canTailor } from "@paperkite/core/Documents";
import { useGT } from "gt-react";
import { FileText, RefreshCw, Bot, UserRound } from "lucide-react";
import { useEffect, useImperativeHandle, type Ref, useState } from "react";
import {
  AlertDialog,
  AlertDialogPopup,
  AlertDialogTitle,
  AlertDialogHeader,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
} from "../../components/ui/alert-dialog";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../../components/ui/dialog";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../../components/ui/select";
import { Spinner } from "../../components/ui/spinner";
import { DocumentLibrary, FieldsForm, Pdf, useDocumentActions } from "./Controls";
import { requestDocument } from "./documentApi";
import { SignaturePreview } from "./SignatureInput";
import { ProfileEditor } from "./ProfileEditor";
import { TemplateImport } from "./TemplateImport";
import { useVersionLabel } from "./TemplateVersions";

function Preview({
  document,
  saved,
  title,
}: {
  document: Snapshot;
  saved: string | null;
  title: string;
}) {
  const gt = useGT();
  const [preview, setPreview] = useState<{ document: Snapshot; data: string | null } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- debounce the PDF request and cancel stale server renders when the draft changes
  useEffect(() => {
    if (saved) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void requestDocument(
        { action: "preview", templateId: document.templateId, fields: document.fields },
        controller.signal,
      ).then((result) => {
        if (!controller.signal.aborted)
          setPreview({ document, data: result.type === "pdf" ? result.data : null });
      });
    }, 700);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [document, saved]);
  const data = saved ?? preview?.data;
  const loading = !saved && preview?.document !== document;
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        {loading ? (
          <>
            <Spinner />
            {gt("Updating preview…")}
          </>
        ) : saved ? (
          gt("PDF from saved application")
        ) : (
          gt("Preview")
        )}
      </div>
      {data ? (
        <Pdf data={data} title={title} filename={saved ? title + ".pdf" : undefined} />
      ) : (
        !loading && (
          <p role="alert" className="text-sm text-destructive">
            {gt("Could not generate the PDF. Check the template, fonts and isolated renderer.")}
          </p>
        )
      )}
    </div>
  );
}

type Target = { applicationId: string; kind: DocumentKind };

type GuardProps = { dirtyRef?: Ref<boolean> | undefined };
function Editor({
  dirtyRef,
  initial,
  letter,
  refreshLetters,
  target,
  reload,
}: {
  initial: Library;
  target: Target;
  reload: () => void;
} & GuardProps &
  LetterProps) {
  const gt = useGT();
  const [currentSignature, setCurrentSignature] = useState(
    initial.profile.fields.find((f) => f.key === "signature")?.signature,
  );
  const [templates, setTemplates] = useState(initial.templates);
  const versionLabel = useVersionLabel();
  const [editingProfile, setEditingProfile] = useState<{
    profile: Library["profile"];
    section: "personal" | "signature";
  } | null>(null);
  const [draft, setDraft] = useState(initial.document ?? initial.initialDraft ?? null);
  const [stored, setStored] = useState(initial.document);
  const [pdf, setPdf] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<Snapshot | null>(null);
  const [beforeAgent, setBeforeAgent] = useState<Snapshot | null>(null);
  const { busy, run, error } = useDocumentActions();
  const template = templates.find((t) => t.id === draft?.templateId);
  const dirty = draft !== stored;
  const [letterEdit, setLetterEdit] = useState<string | null>(null);
  const [fromLetter, setFromLetter] = useState(false);
  const changed =
    letterEdit !== null || (dirty && draft !== (stored ?? initial.initialDraft ?? null));
  useImperativeHandle(dirtyRef, () => changed, [changed]);
  const { guard, confirmation } = useDiscardGuard();
  const signature = draft?.fields.find((f) => f.key === "signature");
  const missingSignature = !!signature && !signature.signature;
  const title = target.kind === "cv" ? gt("CV") : gt("Cover letter");
  const change = (next: Snapshot) => {
    setSuggestion(null);
    setPdf(null);
    setDraft(next);
  };
  const [pending, setPending] = useState<{
    next: Snapshot;
    lost: Snapshot["fields"];
    latestSignature: string | undefined;
  } | null>(null);
  const applyTemplate = (next: Snapshot, latestSignature?: string) => {
    if (next.fields.some((f) => f.key === "signature")) setCurrentSignature(latestSignature);
    setPending(null);
    setBeforeAgent(null);
    change(next);
  };
  const open = async (templateId: string, reset = false) => {
    const result = await run({ action: "open", ...target, templateId });
    if (result.type !== "fields") return;
    const latest = result.fields.find((f) => f.key === "signature");

    const fields = result.fields.map((field) => {
      const current = !reset && draft?.fields.find((f) => f.key === field.key);
      return current ? { ...current, label: field.label } : field;
    });
    const next = { templateId, fields, revision: stored?.revision ?? 0 };
    const lost =
      draft?.fields.filter(
        (field) =>
          !fields.some((f) => f.key === field.key) &&
          (field.signature || field.entries.some((entry) => entry.trim())),
      ) ?? [];
    if (!reset && lost.length) setPending({ next, lost, latestSignature: latest?.signature });
    else applyTemplate(next, latest?.signature);
  };
  const editProfile = async (section: "personal" | "signature" = "personal") => {
    // Settings can update the profile while this application and its draft stay open.
    const result = await run({ action: "library", kind: target.kind, applicationId: null });
    if (result.type === "library") {
      setCurrentSignature(
        result.library.profile.fields.find((f) => f.key === "signature")?.signature,
      );
      setEditingProfile({ profile: result.library.profile, section });
    }
  };
  const imported = async (item: Template) => {
    const result = await run({ action: "library", ...target });
    if (result.type !== "library") return;
    setCurrentSignature(
      result.library.profile.fields.find((f) => f.key === "signature")?.signature,
    );
    setTemplates(result.library.templates);
    if (!draft) await open(item.id);
  };
  const save = async () => {
    if (!draft) return;
    const result = await run({ action: "save", ...target, document: draft });
    if (result.type !== "saved") return;
    const saved = { ...draft, revision: draft.revision + 1 };
    setStored(saved);
    change(saved);
    setBeforeAgent(null);
  };
  const generate = async () => {
    if (!stored || dirty) return;
    const result = await run({ action: "pdf", ...target, revision: stored.revision });
    if (result.type === "pdf") setPdf(result.data);
  };
  const tailor = async () => {
    setFromLetter(false);
    if (!draft) return;
    const result = await run({
      action: "tailor",
      ...target,
      fields: draft.fields.filter(canTailor),
    });
    if (result.type === "fields")
      setSuggestion({
        ...draft,
        fields: draft.fields.map(
          (field) => result.fields.find((next) => next.key === field.key) ?? field,
        ),
      });
  };
  const edits =
    suggestion?.fields.flatMap((field, index) =>
      field.entries.flatMap((text, i) => {
        const original = draft?.fields[index]?.entries[i];
        if (original === text || original === undefined || field.hidden?.includes(i)) return [];
        return [{ key: field.key + ":" + i, label: field.label, original, text }];
      }),
    ) ?? [];
  const firstTemplate = !templates.length && !draft;
  const guidance = !draft && (
    <div className="grid w-full justify-items-center gap-3">
      {busy ? <Spinner /> : <FileText className="size-8 text-muted-foreground" />}
      <h2 className="text-lg font-medium">{title}</h2>
      <p className="text-sm text-balance text-muted-foreground">
        {templates.length
          ? gt("Choose a template for this application.")
          : gt("Import a DOCX, ODT or TEX file, or a LaTeX project as a ZIP.")}
      </p>
    </div>
  );
  const importer = (
    <TemplateImport
      kind={target.kind}
      selectedId={draft?.templateId}
      onSaved={(item) => void imported(item)}
    >
      {firstTemplate && <div className="mb-4 w-full">{guidance}</div>}
    </TemplateImport>
  );
  return (
    <section className="space-y-5">
      {confirmation}
      <AlertDialog
        open={!!pending}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>{gt("Switch templates?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {gt(
                "The new template has no matching fields for the following content. If you switch, it will be removed from this draft.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-48 list-disc overflow-y-auto pl-5 text-sm wrap-anywhere">
            {pending?.lost.map(({ key, label }) => (
              <li key={key}>{label}</li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogAction variant="outline" onClick={() => setPending(null)}>
              {gt("Cancel")}
            </AlertDialogAction>
            <Button
              variant="destructive"
              onClick={() => {
                if (pending) applyTemplate(pending.next, pending.latestSignature);
              }}
            >
              {gt("Switch template")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
      <div className="flex flex-wrap items-center gap-2">
        {templates.length > 0 && (
          <div className="min-w-0 flex-[1_1_15rem]">
            <Select
              value={draft?.templateId ?? null}
              onValueChange={(id) => {
                if (id) void open(id);
              }}
              disabled={busy}
            >
              <SelectTrigger aria-label={gt("Template")}>
                <FileText />
                <span className="truncate">
                  {template ? versionLabel(template) : gt("Choose a template")}
                </span>
              </SelectTrigger>
              <SelectPopup>
                {templates.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {versionLabel(t)} · {t.format.toUpperCase()}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        )}
        {!firstTemplate && importer}
        <Button variant="outline" disabled={busy} onClick={() => void editProfile()}>
          <UserRound />
          {gt("My profile")}
        </Button>
      </div>
      {target.kind === "cover" && (
        <CoverDraft
          applicationId={target.applicationId}
          letter={letter}
          refreshLetters={refreshLetters}
          document={draft}
          busy={busy}
          edit={letterEdit}
          onEdit={setLetterEdit}
          onApply={(key, text) => {
            if (!draft) return;
            setFromLetter(true);
            setSuggestion({
              ...draft,
              fields: draft.fields.map((f) => (f.key === key ? { ...f, entries: [text] } : f)),
            });
          }}
        />
      )}
      {suggestion && draft && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setSuggestion(null);
          }}
        >
          <DialogPopup>
            <DialogHeader>
              <DialogTitle>
                {fromLetter ? gt("Apply to template") : gt("Tailor with Codex")}
              </DialogTitle>
            </DialogHeader>
            <DialogPanel>
              {edits.length === 0 ? (
                <p>{gt("No changes suggested.")}</p>
              ) : (
                <div className="space-y-5">
                  {edits.map((edit) => (
                    <section
                      key={edit.key}
                      className="space-y-2 text-sm whitespace-pre-wrap wrap-anywhere"
                    >
                      <h3 className="font-medium">{edit.label}</h3>
                      <del className="block text-muted-foreground">{edit.original}</del>
                      <ins className="block no-underline">{edit.text}</ins>
                    </section>
                  ))}
                </div>
              )}
            </DialogPanel>
            <DialogFooter>
              <Button variant="outline" onClick={() => setSuggestion(null)}>
                {gt("Cancel")}
              </Button>
              {edits.length > 0 && (
                <Button
                  onClick={() => {
                    setBeforeAgent(draft);
                    change(suggestion);
                  }}
                >
                  {gt("Apply suggestion")}
                </Button>
              )}
            </DialogFooter>
          </DialogPopup>
        </Dialog>
      )}
      {editingProfile && (
        <ProfileEditor
          profile={editingProfile.profile}
          initialSection={editingProfile.section}
          onClose={() => setEditingProfile(null)}
          onSave={(fields) => {
            setCurrentSignature(fields.find((f) => f.key === "signature")?.signature);
            setEditingProfile(null);
          }}
        />
      )}
      {error && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          <Button variant="outline" size="sm" onClick={() => guard(changed, reload)}>
            {gt("Reload")}
          </Button>
        </div>
      )}
      {draft ? (
        <div className="grid items-start gap-5 @min-[54rem]/application:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)]">
          <fieldset disabled={busy} className="grid min-w-0 gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button disabled={!dirty || busy || missingSignature} onClick={() => void save()}>
                  {gt("Save changes")}
                </Button>
                <Button
                  variant="outline"
                  disabled={dirty || busy || missingSignature}
                  onClick={() => void generate()}
                >
                  <FileText />
                  {gt("Create PDF")}
                </Button>
                {dirty && stored && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      change(stored);
                      setBeforeAgent(null);
                    }}
                  >
                    {gt("Discard")}
                  </Button>
                )}
                {busy && <Spinner />}
              </div>
              <p role="status" className="text-xs text-muted-foreground">
                {dirty
                  ? gt("Save this version before leaving or creating the PDF.")
                  : gt("Saved for this application only.")}
              </p>
            </div>
            {signature && (
              <div className="grid gap-2">
                <h3 className="text-sm font-medium">{gt("Signature")}</h3>
                {signature.signature ? (
                  <SignaturePreview value={signature.signature} />
                ) : (
                  <p role="alert" className="text-sm text-destructive">
                    {gt("This template requires a signature.")}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {currentSignature && currentSignature !== signature.signature && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setBeforeAgent(null);
                        change({
                          ...draft,
                          fields: draft.fields.map((f) =>
                            f === signature ? { ...f, signature: currentSignature } : f,
                          ),
                        });
                      }}
                    >
                      {gt("Use profile signature")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost-muted"
                    onClick={() => void editProfile("signature")}
                  >
                    {currentSignature ? gt("Replace signature") : gt("Add signature")}
                  </Button>
                </div>
              </div>
            )}
            <FieldsForm fields={draft.fields} onChange={(fields) => change({ ...draft, fields })} />
            <div className="space-y-2 border-t pt-4">
              <Button
                size="multiline"
                variant="outline"
                onClick={() => guard(changed, () => void open(draft.templateId, true))}
              >
                <RefreshCw />
                {gt("Reset from profile and application")}
              </Button>
              <p className="text-xs text-muted-foreground">
                {gt(
                  "Replaces the current draft with the latest profile, application and template defaults.",
                )}
              </p>
            </div>
            {draft.fields.some(canTailor) && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => void tailor()}>
                    <Bot />
                    {gt("Tailor with Codex")}
                  </Button>
                  {beforeAgent && (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        change(beforeAgent);
                        setBeforeAgent(null);
                      }}
                    >
                      {gt("Undo suggestion")}
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {gt(
                    "Codex receives the job posting, company, position, draft text, saved CV and professional background, including hidden entries and notes. Usage may incur charges. Review the suggestion before saving.",
                  )}
                </p>
              </div>
            )}
          </fieldset>
          <div className="min-w-0 @min-[54rem]/application:sticky @min-[54rem]/application:top-4">
            {!missingSignature && <Preview document={draft} saved={pdf} title={title} />}
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-lg space-y-3 py-16 text-center">
          {firstTemplate ? importer : guidance}
          <p className="text-xs text-balance text-muted-foreground">
            {gt("Anyone with server access can see imports and your profile.")}
          </p>
        </div>
      )}
    </section>
  );
}

export function ApplicationDocuments({
  dirtyRef,
  letter,
  refreshLetters,
  ...target
}: Target & GuardProps & LetterProps) {
  return (
    <DocumentLibrary key={target.applicationId + target.kind} {...target}>
      {(library, reload) => (
        <Editor
          letter={letter}
          refreshLetters={refreshLetters}
          dirtyRef={dirtyRef}
          initial={library}
          target={target}
          reload={reload}
        />
      )}
    </DocumentLibrary>
  );
}
