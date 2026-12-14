import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import {
  sources,
  type DocumentKind,
  type DocumentRequest,
  type Library,
  type Field,
  type FieldSource,
  type ProfileField,
} from "@paperkite/contracts/documents";
import { entryText, isList, isProfile } from "@paperkite/core/Documents";
import { Base64 } from "effect/encoding";
import { useGT } from "gt-react";
import { Download, Eye, EyeOff, Plus, X } from "lucide-react";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../../components/ui/select";
import { Spinner } from "../../components/ui/spinner";
import { Textarea } from "../../components/ui/textarea";
import { ApplicantAddress, isAddress } from "./ApplicantAddress";
import { SignatureInput } from "./SignatureInput";
import { requestDocument } from "./documentApi";
import * as Result from "effect/Result";

const PdfViewer = lazy(() => import("../../components/files/PdfViewer"));

export function DocumentLibrary({
  applicationId,
  kind,
  children,
}: {
  applicationId: string | null;
  kind: DocumentKind;
  children: (library: Library, reload: () => void) => ReactNode;
}) {
  const gt = useGT();
  const [library, setLibrary] = useState<Library | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState({ action: "library" as const, applicationId, kind });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- load a fresh server snapshot on entry and cancel the request on navigation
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
  return library ? children(library, reload) : <Spinner />;
}

export function useDocumentActions() {
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (request: DocumentRequest) => {
    setBusy(true);
    setError("");
    const response = await requestDocument(request);
    if (response.type === "question" && (request.action === "preview" || request.action === "pdf"))
      setError([gt("Missing files or fonts"), ...response.missing].join(" · "));
    if (response.type === "error")
      setError(
        {
          invalid:
            "original" in request && request.original.format === "zip"
              ? gt("Check the ZIP. Include a complete LaTeX document, its source files and images.")
              : gt(
                  "Check the file and field assignments. Use a self-contained DOCX, ODT or UTF-8 TEX file without macros or embedded objects.",
                ),
          signature: gt("A valid signature is required. Add it and try again."),
          contextLimit: gt(
            "The full application and profile exceed the input limit. Shorten the text and try again.",
          ),
          inUse: gt("This version is still in use by an application, a draft or another version."),
          conflict: gt("This document or profile changed in another window. Reload before saving."),
          download: gt(
            "Could not download or verify the TeX packages. Your draft is safe. Try again.",
          ),
          buildChanged: gt(
            "The PDF software has changed. Check and approve a new template version.",
          ),
          renderer: gt(
            "Could not generate the PDF. Check the template, fonts and isolated renderer.",
          ),
          agent: gt(
            "The model could not complete the analysis. Check the model settings or edit the fields manually.",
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

export function PdfDownload({ data, filename }: { data: string; filename: string }) {
  const gt = useGT();
  const url = useAtomValue(pdfUrl(data));
  return url ? (
    <Button variant="outline" size="sm" render={<a href={url} download={filename} />}>
      <Download />
      {gt("Download PDF")}
    </Button>
  ) : null;
}

export function Pdf({
  data,
  title,
  filename,
}: {
  data: string;
  title: string;
  filename?: string | undefined;
}) {
  const url = useAtomValue(pdfUrl(data));
  return (
    <div className="min-w-0 space-y-2">
      {filename && (
        <div className="flex justify-end">
          <PdfDownload data={data} filename={filename} />
        </div>
      )}
      <div className="flex h-[min(68dvh,54rem)] min-h-80 min-w-0 flex-col overflow-hidden rounded-xl border bg-muted/30">
        {url && (
          <Suspense fallback={<Spinner />}>
            <PdfViewer key={url} src={url} title={title} />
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
    address: gt("Applicant address"),
    street: gt("Street"),
    houseNumber: gt("House number"),
    addressExtra: gt("Address line 2"),
    postalCode: gt("Postal code"),
    city: gt("City"),
    country: gt("Country"),
    signature: gt("Signature"),
    recipientAddress: gt("Recipient address"),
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

export function FieldsForm(
  props:
    | {
        profile: true;
        needsSignature: boolean;
        fields: readonly ProfileField[];
        onChange: (fields: readonly ProfileField[]) => void;
      }
    | { profile?: false; fields: readonly Field[]; onChange: (fields: readonly Field[]) => void },
) {
  const { fields, profile } = props;
  const gt = useGT();
  const labels = useFieldLabels();
  const hasAddress = fields.some((f) => isAddress(f.key));
  const remaining = sources.filter(
    (key) =>
      isProfile(key) &&
      (!isAddress(key) || (key === "address" && !hasAddress)) &&
      !fields.some((f) => f.key === key),
  );
  return (
    <div className="grid min-w-0 gap-4">
      {props.profile && hasAddress && (
        <ApplicantAddress fields={fields} labels={labels} onChange={props.onChange} />
      )}
      {fields.map((field) => {
        if (props.profile && isAddress(field.key)) return null;
        if (field.key === "signature") {
          if (!props.profile) return null;
          return (
            <div key={field.key} className="grid gap-2">
              <h3 className="text-sm font-medium">{labels.signature}</h3>
              <SignatureInput
                required={props.needsSignature}
                value={field.signature}
                onChange={(signature) =>
                  props.onChange(
                    props.fields.map((f) =>
                      f === field
                        ? {
                            key: f.key,
                            label: f.label,
                            entries: [""],
                            ...(signature ? { signature } : {}),
                          }
                        : f,
                    ),
                  )
                }
              />
            </div>
          );
        }
        const list = isList(field.key);
        const values: ProfileField["entries"] = field.entries;
        const previousHidden = "hidden" in field ? field.hidden : undefined;
        const replace = (entries: ProfileField["entries"], hidden = previousHidden) => {
          if (props.profile) {
            props.onChange(
              props.fields.map((item) => (item.key === field.key ? { ...item, entries } : item)),
            );
          } else {
            props.onChange(
              props.fields.map((item) =>
                item.key !== field.key
                  ? item
                  : {
                      key: field.key,
                      label: field.label,
                      entries: entries.map(entryText),
                      ...(hidden?.length ? { hidden } : {}),
                    },
              ),
            );
          }
        };
        const multiline =
          list ||
          field.key === "summary" ||
          field.key === "address" ||
          field.key === "recipientAddress" ||
          field.key.startsWith("text:");
        const label =
          field.key === "address" || field.key === "recipientAddress"
            ? labels[field.key]
            : field.label;
        return (
          <fieldset key={field.key} className="grid min-w-0 gap-2">
            <legend className="mb-1.5 text-sm font-medium wrap-anywhere">{label}</legend>
            {field.entries.map((entry, i) => {
              const hidden = previousHidden ?? [];
              const excluded = hidden.includes(i);
              const props = {
                disabled: excluded,
                "aria-label": list ? field.label + " " + (i + 1) : label,
                value: entryText(entry),
                maxLength: 8000,
                onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                  replace(
                    values.with(
                      i,
                      typeof entry === "string"
                        ? event.target.value
                        : { ...entry, text: event.target.value },
                    ),
                  ),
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
          onSelect={(key) =>
            props.onChange([...fields, { key, label: labels[key], entries: [""] }])
          }
        />
      )}
    </div>
  );
}
