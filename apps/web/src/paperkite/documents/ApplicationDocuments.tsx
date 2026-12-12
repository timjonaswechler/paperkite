import type {
  DocumentKind,
  Field,
  Library,
  Snapshot,
  Template,
} from "@paperkite/contracts/documents";
import { useGT } from "gt-react";
import { FileText, RefreshCw, Bot, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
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
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../../components/ui/select";
import { Spinner } from "../../components/ui/spinner";
import { FieldsForm, Pdf, requestDocument, useDocumentActions } from "./Controls";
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

function ProfileEditor({
  profile,
  onSave,
  onClose,
}: {
  profile: Library["profile"];
  onSave: (fields: readonly Field[]) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const [fields, setFields] = useState(profile.fields);
  const { run, error, busy } = useDocumentActions();
  const save = async () => {
    const result = await run({ action: "profile", profile: { ...profile, fields } });
    if (result.type === "saved") onSave(fields);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{gt("My profile")}</DialogTitle>
          <DialogDescription>
            {gt("Changes apply to new documents. Saved applications keep their own copy.")}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <FieldsForm fields={fields} onChange={setFields} profile />
        </DialogPanel>
        <DialogFooter>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button variant="outline" onClick={onClose}>
            {gt("Cancel")}
          </Button>
          <Button disabled={busy} onClick={() => void save()}>
            {gt("Save profile")}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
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
  const [profile, setProfile] = useState(initial.profile);
  const [editingProfile, setEditingProfile] = useState(false);
  const [draft, setDraft] = useState(initial.document);
  const [stored, setStored] = useState(initial.document);
  const [pdf, setPdf] = useState<string | null>(null);
  const [beforeAgent, setBeforeAgent] = useState<Snapshot | null>(null);
  const { busy, run, error } = useDocumentActions();
  const template = templates.find((t) => t.id === draft?.templateId);
  const dirty = draft !== stored;
  const title = target.kind === "cv" ? gt("CV") : gt("Cover letter");
  const change = (next: Snapshot) => {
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
  const imported = async (item: Template) => {
    const result = await run({ action: "library", ...target });
    if (result.type !== "library") return;
    setTemplates(result.library.templates);
    setProfile(result.library.profile);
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
    if (result.type === "fields") {
      setBeforeAgent(draft);
      change({ ...draft, fields: result.fields });
    }
  };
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
        <Button variant="outline" disabled={busy} onClick={() => setEditingProfile(true)}>
          <UserRound />
          {gt("My profile")}
        </Button>
      </div>
      {editingProfile && (
        <ProfileEditor
          profile={profile}
          onClose={() => setEditingProfile(false)}
          onSave={(fields) => {
            setProfile({ fields, revision: profile.revision + 1 });
            setEditingProfile(false);
          }}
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
                    "Sends the job posting, company, position and editable content to Codex. Usage may incur charges. Review the suggestion before saving.",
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
                  "Import a Word or LaTeX document and mark the fields you want to reuse. The original, template and profile are shared on this server.",
                )}
          </p>
        </div>
      )}
    </section>
  );
}

export function ApplicationDocuments({ applicationId, kind }: Target) {
  const gt = useGT();
  const [library, setLibrary] = useState<Library | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState({ action: "library" as const, applicationId, kind });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- load the selected application on entry and abort when leaving its document tab
  useEffect(() => {
    const controller = new AbortController();
    void requestDocument(query, controller.signal).then((response) => {
      if (controller.signal.aborted) return;
      if (response.type === "library") setLibrary(response.library);
      else setFailed(true);
    });
    return () => controller.abort();
  }, [query]);
  const reload = () => {
    setFailed(false);
    setLibrary(null);
    setQuery({ action: "library", applicationId, kind });
  };
  if (failed)
    return (
      <Button variant="outline" onClick={reload}>
        {gt("Try again")}
      </Button>
    );
  return library ? (
    <Editor initial={library} target={{ applicationId, kind }} reload={reload} />
  ) : (
    <Spinner />
  );
}
