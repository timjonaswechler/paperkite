import type {
  DocumentKind,
  DocumentResult,
  ProfileField,
  Library,
  Mapping,
  Original,
  Template,
} from "@paperkite/contracts/documents";
import { checkMappings, defaultFields, isProfile } from "@paperkite/core/Documents";
import { Base64 } from "effect/encoding";
import { useGT } from "gt-react";
import { FileUp, Plus, ScanText, X } from "lucide-react";
import { useRef, useState } from "react";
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
import { Input } from "../../components/ui/input";
import { Spinner } from "../../components/ui/spinner";
import { Textarea } from "../../components/ui/textarea";
import { randomUUID } from "../../lib/utils";
import { FieldsForm, Pdf, SourceSelect, useDocumentActions, useFieldLabels } from "./Controls";

type DraftMapping = Mapping & { uid: string };
const identify = (items: readonly Mapping[]) =>
  items.map((item) => ({ ...item, uid: randomUUID() }));
type Inspection = Extract<DocumentResult, { type: "inspection" }>;
type ImportData = { original: Original; inspection: Inspection; profile: Library["profile"] };

function FieldAssignments({
  segments,
  mappings,
  change,
}: {
  segments: readonly string[];
  mappings: readonly DraftMapping[];
  change: (next: readonly DraftMapping[]) => void;
}) {
  const gt = useGT();
  const labels = useFieldLabels();
  const [all, setAll] = useState(mappings.length === 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">
          {gt("Editable fields ({count})", { count: mappings.length })}
        </h3>
        <Button variant="ghost" size="sm" onClick={() => setAll(!all)}>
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

function TemplateEditor({
  kind,
  data,
  initialName,
  onSaved,
  onCancel,
}: {
  kind: DocumentKind;
  data: ImportData;
  initialName: string;
  onSaved: (template: Template) => void;
  onCancel: () => void;
}) {
  const gt = useGT();
  const { inspection, original, profile } = data;
  const [name, setName] = useState(initialName);
  const [mappings, setMappings] = useState<readonly DraftMapping[]>(() =>
    identify(inspection.mappings),
  );
  const [review, setReview] = useState<readonly ProfileField[] | null>(null);
  const [analyzed, setAnalyzed] = useState(false);
  const { run, busy, error } = useDocumentActions();
  const analyze = async () => {
    const result = await run({ action: "analyze", kind, segments: inspection.segments });
    if (result.type === "analysis") {
      setMappings(identify(result.mappings));
      setAnalyzed(true);
    }
  };
  const prepare = () => {
    const imported = defaultFields(mappings.toSorted((a, b) => a.index - b.index)).filter((f) =>
      isProfile(f.key),
    );
    setReview([
      ...profile.fields,
      ...imported.filter((f) => !profile.fields.some((old) => old.key === f.key)),
    ]);
  };
  const save = async () => {
    if (!review) return;
    const template = { id: randomUUID(), name: name.trim(), kind, format: original.format };
    const result = await run({
      action: "import",
      template,
      original,
      mappings: mappings
        .toSorted((a, b) => a.index - b.index)
        .map(({ index, match, label, source }) => ({ index, match, label, source })),
      profile: { ...profile, fields: review },
    });
    if (result.type === "saved") onSaved(template);
  };
  const valid = checkMappings(inspection.segments, mappings);
  return (
    <>
      <DialogHeader>
        <DialogTitle>{review ? gt("Review your profile") : gt("Create a template")}</DialogTitle>
        <DialogDescription>
          {review
            ? gt("Existing values are kept. Changes here apply to future documents.")
            : gt("Choose which parts of the original can change for each application.")}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="grid items-start gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <fieldset disabled={busy} className="grid min-w-0 gap-4 text-sm">
            {review ? (
              <FieldsForm fields={review} onChange={setReview} profile />
            ) : (
              <>
                <label className="grid gap-1.5 font-medium">
                  {gt("Template name")}
                  <Input maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <div className="space-y-2 rounded-lg bg-muted/50 p-3">
                  <Button variant="outline" onClick={() => void analyze()}>
                    <ScanText />
                    {gt("Detect fields with Codex")}
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    {gt(
                      "Sends the extracted text to Codex and replaces the field suggestions. Usage may incur charges. You can also assign fields manually.",
                    )}
                  </p>
                </div>
                <FieldAssignments
                  key={String(analyzed)}
                  segments={inspection.segments}
                  mappings={mappings}
                  change={setMappings}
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
          <div className="min-w-0 md:sticky md:top-0">
            {inspection.pdf ? (
              <Pdf data={inspection.pdf} title={name} />
            ) : (
              <p className="text-sm text-muted-foreground">
                {gt(
                  "No PDF preview available. Check that the file is self-contained and the renderer is installed.",
                )}
              </p>
            )}
          </div>
        </div>
      </DialogPanel>
      <DialogFooter>
        {error && (
          <p role="alert" className="mr-auto text-sm text-destructive">
            {error}
          </p>
        )}
        {busy && <Spinner />}
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => (review ? setReview(null) : onCancel())}
        >
          {review ? gt("Back") : gt("Cancel")}
        </Button>
        <Button
          disabled={busy || !name.trim() || !mappings.length || !valid}
          onClick={() => (review ? void save() : prepare())}
        >
          {review ? gt("Save template and profile") : gt("Review profile")}
        </Button>
      </DialogFooter>
    </>
  );
}

export function TemplateImport({
  kind,
  onSaved,
}: {
  kind: DocumentKind;
  onSaved?: (template: Template) => void;
}) {
  const gt = useGT();
  const input = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<ImportData | null>(null);
  const [name, setName] = useState("");
  const [saved, setSaved] = useState("");
  const { busy, run, error, setError } = useDocumentActions();
  const [reading, setReading] = useState(false);
  const read = async (file: File) => {
    setSaved("");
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
      const inspection = await run({ action: "inspect", original });
      if (inspection.type === "inspection") {
        const response = await run({ action: "library", kind, applicationId: null });
        if (response.type === "library") {
          setName(file.name.slice(0, -ext.length - 1).slice(0, 120));
          setData({ inspection, profile: response.library.profile, original });
        }
      }
    } else setError(gt("Could not read the file."));
    setReading(false);
  };
  return (
    <div className="min-w-0 space-y-1">
      <input
        type="file"
        ref={input}
        hidden
        accept=".docx,.odt,.tex,.zip"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void read(file);
        }}
      />
      <Button
        title={gt(
          "For LaTeX projects, upload a ZIP containing only the files you want to share on this server.",
        )}
        variant="outline"
        disabled={busy || reading}
        onClick={() => input.current?.click()}
      >
        {reading ? <Spinner /> : <FileUp />}
        {kind === "cv" ? gt("Import CV") : gt("Import cover letter")}
      </Button>
      {error && (
        <p className="max-w-sm text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
      {saved && (
        <p className="text-xs text-muted-foreground wrap-anywhere" role="status">
          {gt("Saved {name}", { name: saved })}
        </p>
      )}
      <Dialog
        open={data !== null}
        onOpenChange={(open) => {
          if (!open) setData(null);
        }}
      >
        <DialogPopup className="max-w-6xl" bottomStickOnMobile={false}>
          {data && (
            <TemplateEditor
              kind={kind}
              data={data}
              initialName={name}
              onCancel={() => setData(null)}
              onSaved={(template) => {
                setData(null);
                if (onSaved) onSaved(template);
                else setSaved(template.name);
              }}
            />
          )}
        </DialogPopup>
      </Dialog>
    </div>
  );
}

export function DocumentSetup() {
  const gt = useGT();
  return (
    <section className="space-y-3 border-t py-5">
      <h2 className="font-medium">{gt("Document templates (optional)")}</h2>
      <p className="text-sm text-muted-foreground">
        {gt(
          "Import a Word, LibreOffice or LaTeX file now or later in an application. Original files, templates and profile details are shared with everyone who has server access.",
        )}{" "}
        {gt(
          "For LaTeX projects, upload a ZIP containing only the files you want to share on this server.",
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <TemplateImport kind="cv" />
        <TemplateImport kind="cover" />
      </div>
    </section>
  );
}
