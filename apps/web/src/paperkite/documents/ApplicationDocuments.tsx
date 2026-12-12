import type { DocumentKind, Library, Snapshot, Template } from "@paperkite/contracts/documents";
import { useGT } from "gt-react";
import { FileText, RefreshCw, Bot, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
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
import { ProfileEditor } from "./ProfileEditor";
import { TemplateImport } from "./TemplateImport";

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

function Editor({
  initial,
  target,
  reload,
}: {
  initial: Library;
  target: Target;
  reload: () => void;
}) {
  const gt = useGT();
  const [templates, setTemplates] = useState(initial.templates);
  const [editingProfile, setEditingProfile] = useState<Library["profile"] | null>(null);
  const [draft, setDraft] = useState(initial.document);
  const [stored, setStored] = useState(initial.document);
  const [pdf, setPdf] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<Snapshot | null>(null);
  const [beforeAgent, setBeforeAgent] = useState<Snapshot | null>(null);
  const { busy, run, error } = useDocumentActions();
  const template = templates.find((t) => t.id === draft?.templateId);
  const dirty = draft !== stored;
  const title = target.kind === "cv" ? gt("CV") : gt("Cover letter");
  const change = (next: Snapshot) => {
    setSuggestion(null);
    setPdf(null);
    setDraft(next);
  };
  const open = async (templateId: string, reset = false) => {
    const result = await run({ action: "open", ...target, templateId });
    if (result.type !== "fields") return;
    const fields = result.fields.map((field) => {
      const current = !reset && draft?.fields.find((f) => f.key === field.key);
      return current ? { ...current, label: field.label } : field;
    });
    setBeforeAgent(null);
    change({ templateId, fields, revision: stored?.revision ?? 0 });
  };
  const editProfile = async () => {
    // Settings can update the profile while this application and its draft stay open.
    const result = await run({ action: "library", kind: target.kind, applicationId: null });
    if (result.type === "library") setEditingProfile(result.library.profile);
  };
  const imported = async (item: Template) => {
    const result = await run({ action: "library", ...target });
    if (result.type !== "library") return;
    setTemplates(result.library.templates);
    await open(item.id);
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
    if (!draft) return;
    const result = await run({ action: "tailor", ...target, fields: draft.fields });
    if (result.type === "fields") setSuggestion({ ...draft, fields: result.fields });
  };
  const edits =
    suggestion?.fields.flatMap((field, index) =>
      field.entries.flatMap((text, i) => {
        const original = draft?.fields[index]?.entries[i];
        if (original === text || original === undefined || field.hidden?.includes(i)) return [];
        return [{ key: field.key + ":" + i, label: field.label, original, text }];
      }),
    ) ?? [];
  return (
    <section className="space-y-5">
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
                <span className="truncate">{template?.name ?? gt("Choose a template")}</span>
              </SelectTrigger>
              <SelectPopup>
                {templates.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name} · {t.format.toUpperCase()}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        )}
        <TemplateImport kind={target.kind} onSaved={(item) => void imported(item)} />
        <Button variant="outline" disabled={busy} onClick={() => void editProfile()}>
          <UserRound />
          {gt("My profile")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {gt("Imports are saved on this server until you approve or delete them.")}
      </p>
      {suggestion && draft && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setSuggestion(null);
          }}
        >
          <DialogPopup>
            <DialogHeader>
              <DialogTitle>{gt("Tailor with Codex")}</DialogTitle>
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
          profile={editingProfile}
          onClose={() => setEditingProfile(null)}
          onSave={() => setEditingProfile(null)}
        />
      )}
      {error && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          <Button variant="outline" size="sm" onClick={reload}>
            {gt("Reload")}
          </Button>
        </div>
      )}
      {draft ? (
        <div className="grid items-start gap-5 @min-[54rem]/application:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)]">
          <fieldset disabled={busy} className="grid min-w-0 gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button disabled={!dirty || busy} onClick={() => void save()}>
                  {gt("Save changes")}
                </Button>
                <Button variant="outline" disabled={dirty || busy} onClick={() => void generate()}>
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
            <FieldsForm fields={draft.fields} onChange={(fields) => change({ ...draft, fields })} />
            <div className="space-y-2 border-t pt-4">
              <Button variant="outline" onClick={() => void open(draft.templateId, true)}>
                <RefreshCw />
                {gt("Reset from profile and application")}
              </Button>
              <p className="text-xs text-muted-foreground">
                {gt(
                  "Replaces the current draft with the latest profile, application and template defaults.",
                )}
              </p>
            </div>
            {draft.fields.some(
              (f) =>
                ["experience", "skills", "summary"].includes(f.key) || f.key.startsWith("text:"),
            ) && (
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
            <Preview document={draft} saved={pdf} title={title} />
          </div>
        </div>
      ) : (
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
          {busy ? <Spinner /> : <FileText className="size-8 text-muted-foreground" />}
          <h2 className="text-lg font-medium">{title}</h2>
          <p className="text-sm text-muted-foreground">
            {templates.length
              ? gt("Select a template to create a separate version for this application.")
              : gt(
                  "Import a Word, LibreOffice or LaTeX document and mark the fields you want to reuse. The original, template and profile are shared on this server.",
                )}{" "}
            {gt(
              "For LaTeX projects, upload a ZIP containing only the files you want to share on this server.",
            )}
          </p>
        </div>
      )}
    </section>
  );
}

export function ApplicationDocuments(target: Target) {
  return (
    <DocumentLibrary key={target.applicationId + target.kind} {...target}>
      {(library, reload) => <Editor initial={library} target={target} reload={reload} />}
    </DocumentLibrary>
  );
}
