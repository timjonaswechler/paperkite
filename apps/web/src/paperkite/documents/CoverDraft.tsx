import {
  isWriting,
  type Letter,
  type LetterStatus,
  type Snapshot,
} from "@paperkite/contracts/documents";
import { useGT } from "gt-react";
import { MailIcon, PencilIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../../components/ui/select";
import { Spinner } from "../../components/ui/spinner";
import { Textarea } from "../../components/ui/textarea";
import { requestLetter } from "./documentApi";

export type LetterProps = {
  letter?: LetterStatus | undefined;
  refreshLetters?: (() => void) | undefined;
};

function hint(state: LetterStatus["state"] | undefined, gt: ReturnType<typeof useGT>) {
  switch (state) {
    case "queued":
      return gt("Waiting", { $context: "thread status" });
    case "running":
      return gt("Writing");
    case "posting":
      return gt("Add the job posting in Overview, then try again.");
    case "background":
      return gt("Add professional experience to your profile or save a CV, then try again.");
    case "timeout":
      return gt("Timed out");
    case "interrupted":
      return gt("Interrupted");
    case "failed":
      return gt("Could not draft the letter. Check the model and try again.");
    case "incomplete":
      return gt(
        "Check the job posting and your qualifications. The model could not substantiate a complete draft.",
      );
    case "changed":
      return gt("The source details changed. Start again with the latest version.");
    case "review":
      return gt("Check the draft against the job posting and your experience before using it.");
    case "saved":
      return gt("Saved for this application only.");
    default:
      return "";
  }
}

export function CoverDraft({
  letter,
  refreshLetters,
  applicationId,
  edit,
  onEdit,
  document,
  busy,
  onApply,
}: LetterProps & {
  applicationId: string;
  edit: string | null;
  onEdit: (value: string | null) => void;
  document: Snapshot | null;
  busy: boolean;
  onApply: (key: string, text: string) => void;
}) {
  const gt = useGT();
  const [stored, setStored] = useState<Letter | null>();
  const [error, setError] = useState("");
  const [request, setRequest] = useState({ action: "read" as const });
  const [saving, setSaving] = useState(false);
  const [writing, setWriting] = useState(false);
  const [field, setField] = useState<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- read the server draft on entry and completion. Typing is independent of late results.
  useEffect(() => {
    const controller = new AbortController();
    void requestLetter({ ...request, applicationId }, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result === "missing" && !letter) setStored(null);
      else if (result && typeof result === "object" && result.revision >= (letter?.revision ?? 0))
        setStored((old) => (old && old.revision > result.revision ? old : result));
      else setError(gt("Could not load the letter."));
    });
    return () => controller.abort();
  }, [applicationId, letter, request, gt]);
  const reload = () => {
    setError("");
    setRequest({ action: "read" });
    refreshLetters?.();
  };
  const text = edit ?? stored?.body ?? "";
  const save = async (action: "retry" | "save") => {
    setSaving(true);
    setError("");
    const target = { applicationId, revision: stored?.revision ?? 0 };
    const result = await requestLetter(
      action === "save" ? { ...target, action, body: text } : { ...target, action },
    );
    if (result && typeof result === "object") {
      setStored(result);
      if (action === "save") onEdit(null);
      refreshLetters?.();
    } else if (result === "disabled")
      setError(gt("Automatic cover letters are off in Document templates."));
    else if (result === "conflict")
      setError(gt("This application was changed elsewhere. Reload before saving."));
    else setError(gt("Could not save the application."));
    setSaving(false);
  };
  if (stored === undefined && !error) return <Spinner />;
  if (stored === null && !writing && !error)
    return (
      <Button variant="outline" onClick={() => setWriting(true)}>
        <PencilIcon />
        {gt("Write a cover letter")}
      </Button>
    );
  const fields = document?.fields.filter((f) => f.key.startsWith("text:")) ?? [];
  const selected = fields.length === 1 ? fields[0] : fields.find((f) => f.key === field);
  const working = stored && isWriting(stored);
  const canRetry = stored && !working && !stored.body;
  const dirty = edit !== null;
  return (
    <section className="grid min-w-0 gap-3 rounded-xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-2 font-medium">
          <MailIcon className="size-4" />
          {gt("Cover letter draft")}
        </h3>
        <span role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
          {working && <Spinner />}
          {hint(stored?.state, gt)}
        </span>
      </div>
      {error && (
        <div role="alert" className="flex items-center gap-2 text-destructive">
          {error}
          <Button variant="outline" size="sm" onClick={reload}>
            {gt("Reload")}
          </Button>
        </div>
      )}
      {stored !== undefined && (
        <>
          {canRetry && (
            <div>
              <Button
                variant="outline"
                size="sm"
                disabled={saving || busy}
                onClick={() => void save("retry")}
              >
                {gt("Retry with AI (may incur costs)")}
              </Button>
            </div>
          )}
          {dirty && stored?.body && stored.body !== text && (
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground">
                {gt("Show saved text")}
              </summary>
              <p className="mt-2 whitespace-pre-wrap wrap-anywhere">{stored.body}</p>
            </details>
          )}
          <Textarea
            value={text}
            aria-label={gt("Cover letter draft")}
            maxLength={8000}
            disabled={saving}
            rows={text ? 8 : 3}
            onChange={(event) => onEdit(event.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={busy || saving || !text.trim() || (!dirty && stored?.state === "saved")}
              onClick={() => void save("save")}
            >
              {gt("Save text")}
            </Button>
            {dirty && (
              <Button variant="ghost" size="sm" disabled={saving} onClick={() => onEdit(null)}>
                {gt("Discard")}
              </Button>
            )}
            {stored?.state === "saved" && !dirty && !!document && (
              <>
                {fields.length > 1 && (
                  <Select value={selected?.key ?? null} onValueChange={setField}>
                    <SelectTrigger aria-label={gt("Text field")}>
                      {selected?.label ?? gt("Text field")}
                    </SelectTrigger>
                    <SelectPopup>
                      {fields.map((f) => (
                        <SelectItem key={f.key} value={f.key}>
                          {f.label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                )}
                {fields.length > 0 ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!selected || selected.entries[0] === text || busy || saving}
                    onClick={() => {
                      if (selected) onApply(selected.key, text);
                    }}
                  >
                    {gt("Apply to template")}
                  </Button>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {gt("This template has no free text field.")}
                  </span>
                )}
              </>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {gt(
              "The text is saved separately. To include it in the PDF, apply it to a text field and save the document.",
            )}
          </p>
        </>
      )}
    </section>
  );
}
