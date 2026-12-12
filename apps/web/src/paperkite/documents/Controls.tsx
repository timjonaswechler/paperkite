import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import {
  DocumentResult,
  sources,
  type DocumentRequest,
  type Field,
  type FieldSource,
} from "@paperkite/contracts/documents";
import { isList, isProfile } from "@paperkite/core/Documents";
import * as Effect from "effect/Effect";
import { Base64 } from "effect/encoding";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { useGT } from "gt-react";
import { Eye, EyeOff, Plus, X } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../../components/ui/select";
import { Spinner } from "../../components/ui/spinner";
import { Textarea } from "../../components/ui/textarea";
import { runtime } from "../../lib/runtime";
import * as Result from "effect/Result";

const PdfViewer = lazy(() => import("../../components/files/PdfViewer"));
export function requestDocument(
  request: DocumentRequest,
  signal?: AbortSignal,
): Promise<DocumentResult> {
  return runtime
    .runPromise(
      HttpClientRequest.post("/api/paperkite/documents").pipe(
        HttpClientRequest.bodyJson(request),
        Effect.flatMap(HttpClient.execute),
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap(HttpClientResponse.schemaBodyJson(DocumentResult)),
        Effect.orElseSucceed(() => ({ type: "error", reason: "storage" }) as const),
      ),
      { signal },
    )
    .catch(() => ({ type: "error", reason: "storage" }) as const);
}

export function useDocumentActions() {
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (request: DocumentRequest) => {
    setBusy(true);
    setError("");
    const response = await requestDocument(request);
    if (response.type === "error")
      setError(
        {
          invalid: gt(
            "Check the file and field assignments. Use a self-contained DOCX, ODT or UTF-8 TEX file without macros or embedded objects.",
          ),
          conflict: gt("This document or profile changed in another window. Reload before saving."),
          renderer: gt(
            "Could not generate the PDF. Check the template, fonts and isolated renderer.",
          ),
          agent: gt(
            "Codex could not complete the analysis. Check the agent setup or edit the fields manually.",
          ),
          storage: gt("Could not read or save the document. Please try again."),
        }[response.reason],
      );
    setBusy(false);
    return response;
  };
  return { run, busy, error, setError };
}

const pdfUrl = Atom.family((data: string) =>
  Atom.make((get) => {
    const decoded = Base64.decode(data);
    if (Result.isFailure(decoded)) return "";
    const url = URL.createObjectURL(
      new Blob([new Uint8Array(decoded.success)], { type: "application/pdf" }),
    );
    get.addFinalizer(() => URL.revokeObjectURL(url));
    return url;
  }),
);

export function Pdf({
  data,
  title,
  filename,
}: {
  data: string;
  title: string;
  filename?: string | undefined;
}) {
  const gt = useGT();
  const url = useAtomValue(pdfUrl(data));
  return (
    <div className="min-w-0 space-y-2">
      {url && filename && (
        <div className="flex justify-end">
          <Button variant="outline" size="sm" render={<a href={url} download={filename} />}>
            {gt("Download PDF")}
          </Button>
        </div>
      )}
      <div className="flex h-[min(68dvh,54rem)] min-h-80 min-w-0 flex-col overflow-hidden rounded-xl border bg-muted/30">
        {url && (
          <Suspense fallback={<Spinner />}>
            <PdfViewer src={url} title={title} />
          </Suspense>
        )}
      </div>
    </div>
  );
}

export function useFieldLabels() {
  const gt = useGT();
  return {
    name: gt("Full name"),
    firstName: gt("First name"),
    lastName: gt("Last name"),
    email: gt("Email"),
    phone: gt("Phone"),
    address: gt("Address"),
    summary: gt("Professional summary"),
    experience: gt("Work experience"),
    education: gt("Education"),
    skills: gt("Skills", { $context: "professional skills on a CV" }),
    company: gt("Company"),
    position: gt("Position"),
    contact: gt("Contact"),
    text: gt("Custom text"),
  };
}

export function SourceSelect({
  source,
  onSelect,
  options = sources,
}: {
  source: FieldSource | null;
  onSelect: (source: FieldSource) => void;
  options?: readonly FieldSource[];
}) {
  const labels = useFieldLabels();
  const gt = useGT();
  return (
    <Select
      value={source}
      onValueChange={(value) => {
        if (value) onSelect(value);
      }}
    >
      <SelectTrigger aria-label={gt("Field source")}>
        {source ? labels[source] : gt("Add profile field")}
      </SelectTrigger>
      <SelectPopup>
        {options.map((key) => (
          <SelectItem key={key} value={key}>
            {labels[key]}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

export function FieldsForm({
  fields,
  onChange,
  profile = false,
}: {
  fields: readonly Field[];
  onChange: (fields: readonly Field[]) => void;
  profile?: boolean;
}) {
  const gt = useGT();
  const labels = useFieldLabels();
  const remaining = sources.filter((key) => isProfile(key) && !fields.some((f) => f.key === key));
  return (
    <div className="grid min-w-0 gap-4">
      {fields.map((field) => {
        const list = isList(field.key);
        const previousHidden = field.hidden;
        const replace = (entries: readonly string[], hidden = previousHidden) =>
          onChange(
            fields.map((item) =>
              item.key !== field.key
                ? item
                : {
                    key: field.key,
                    label: field.label,
                    entries,
                    ...(hidden?.length ? { hidden } : {}),
                  },
            ),
          );
        const multiline =
          list ||
          field.key === "summary" ||
          field.key === "address" ||
          field.key.startsWith("text:");
        return (
          <fieldset key={field.key} className="grid min-w-0 gap-2">
            <legend className="mb-1.5 text-sm font-medium wrap-anywhere">{field.label}</legend>
            {field.entries.map((entry, i) => {
              const hidden = field.hidden ?? [];
              const excluded = hidden.includes(i);
              const props = {
                disabled: excluded,
                "aria-label": list ? field.label + " " + (i + 1) : field.label,
                value: entry,
                maxLength: 8000,
                onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                  replace(field.entries.map((old, j) => (j === i ? event.target.value : old))),
              };
              return (
                <div className="flex items-start gap-1" key={props["aria-label"]}>
                  <div className="min-w-0 flex-1">
                    {multiline ? <Textarea rows={2} {...props} /> : <Input {...props} />}
                  </div>
                  {list && !profile && (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={excluded ? gt("Include entry") : gt("Hide entry")}
                      onClick={() =>
                        replace(
                          field.entries,
                          excluded ? hidden.filter((j) => i !== j) : [...hidden, i],
                        )
                      }
                    >
                      {excluded ? <EyeOff /> : <Eye />}
                    </Button>
                  )}
                  {list && (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={gt("Remove entry")}
                      onClick={() =>
                        replace(
                          field.entries.filter((_, j) => i !== j),
                          hidden.filter((j) => j !== i).map((j) => (j > i ? j - 1 : j)),
                        )
                      }
                    >
                      <X />
                    </Button>
                  )}
                </div>
              );
            })}
            {list && (
              <div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={field.entries.length >= 60}
                  onClick={() => replace([...field.entries, ""])}
                >
                  <Plus />
                  {gt("Add entry")}
                </Button>
              </div>
            )}
          </fieldset>
        );
      })}
      {profile && remaining.length > 0 && (
        <SourceSelect
          source={null}
          options={remaining}
          onSelect={(key) => onChange([...fields, { key, label: labels[key], entries: [""] }])}
        />
      )}
    </div>
  );
}
