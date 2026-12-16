import type { DocumentKind, ImportSession } from "@paperkite/contracts/documents";
import { useGT } from "gt-react";
import { Check, Copy, MessagesSquare, PenLine } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import { Textarea } from "../../components/ui/textarea";
import { writeTextToClipboard } from "../../hooks/useCopyToClipboard";

export type DetectionIssue = "failed" | "empty" | "conflict";

function ChatQuestion({ initial, discard }: { initial: string; discard: () => void }) {
  const gt = useGT();
  const [text, setText] = useState(initial);
  const [result, setResult] = useState<{ text: string; copied: boolean } | null>(null);
  const copied = result?.text === text ? result.copied : undefined;
  const copy = async () => {
    const ok = await writeTextToClipboard(text).catch(() => false);
    setResult({ text, copied: ok });
  };
  return (
    <div className="space-y-2">
      <label className="grid gap-1.5">
        <span className="font-medium text-foreground">{gt("Question for chat")}</span>
        <Textarea
          autoFocus
          rows={3}
          size="sm"
          value={text}
          onChange={(event) => {
            setText(event.currentTarget.value);
            setResult(null);
          }}
        />
      </label>
      <p className="text-xs">
        {gt("Copy the question into a chat of your choice. Nothing is sent automatically.")}
      </p>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {copied === false && (
          <span role="alert" className="text-xs text-destructive">
            {gt("Copy failed")}
          </span>
        )}
        <Button size="sm" variant="ghost-muted" onClick={discard}>
          {gt("Discard")}
        </Button>
        <Button
          size="sm-multiline"
          variant="outline"
          disabled={!text.trim()}
          onClick={() => void copy()}
        >
          {copied ? <Check /> : <Copy />}
          <span aria-live="polite">{copied ? gt("Copied") : gt("Copy question")}</span>
        </Button>
      </div>
    </div>
  );
}

export function FieldDetectionHelp({
  issue,
  kind,
  format,
  onManual,
  onReload,
}: {
  issue: DetectionIssue;
  kind: DocumentKind;
  format: ImportSession["format"];
  onManual: () => void;
  onReload: (() => void) | undefined;
}) {
  const gt = useGT();
  const [question, setQuestion] = useState<string | null>(null);
  const prepare = () => {
    const fileType = format === "zip" ? "LaTeX ZIP" : format.toUpperCase();
    setQuestion(
      kind === "cv"
        ? gt(
            "Automatic field detection failed when I imported my CV template ({format}) into Paperkite. How can I assign the fields manually?",
            { format: fileType },
          )
        : gt(
            "Automatic field detection failed when I imported my cover letter template ({format}) into Paperkite. How can I assign the fields manually?",
            { format: fileType },
          ),
    );
  };
  return (
    <Alert variant="warning" role="group">
      <AlertTitle role="alert">
        {issue === "empty"
          ? gt("No template fields detected.")
          : issue === "conflict"
            ? gt("Field detection settings have changed.")
            : gt("Field detection failed.")}
      </AlertTitle>
      <AlertDescription>
        <p>{gt("Your field assignments are unchanged.")}</p>
        {question === null ? (
          <div className="flex flex-wrap gap-2">
            {issue === "conflict" && onReload && (
              <Button variant="outline" size="sm" onClick={onReload}>
                {gt("Reload")}
              </Button>
            )}
            <Button variant="outline" size="sm-multiline" onClick={onManual}>
              <PenLine />
              {gt("Assign manually")}
            </Button>
            <Button variant="ghost-muted" size="sm-multiline" onClick={prepare}>
              <MessagesSquare />
              {gt("Prepare a question for chat")}
            </Button>
          </div>
        ) : (
          <ChatQuestion initial={question} discard={() => setQuestion(null)} />
        )}
      </AlertDescription>
    </Alert>
  );
}
