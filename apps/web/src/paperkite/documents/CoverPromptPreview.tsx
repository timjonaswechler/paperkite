import { previewCoverLetterPrompt } from "@paperkite/core/CoverPrompt";
import { useGT } from "gt-react";
import { Check, ChevronRight, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../../components/ui/collapsible";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";

// The data comes from the same prompt builder as the request. Never tokenize user text.
function Placeholders({ data }: { data: ReturnType<typeof previewCoverLetterPrompt>["data"] }) {
  const tokens = JSON.stringify(data, null, 2).split(/(\{\{\w+\}\}|"\w+"(?=:))/g);
  return (
    <span className="text-muted-foreground">
      {tokens.map((token, index) => {
        if (index % 2 === 0) return token;
        return (
          <span
            key={token}
            className={
              token.startsWith("{{")
                ? "font-medium text-info-foreground"
                : "text-success-foreground"
            }
          >
            {token}
          </span>
        );
      })}
    </span>
  );
}

export function CoverPromptPreview({ instructions }: { instructions: string }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    onCopy: () => setFailed(false),
    onError: () => setFailed(true),
  });
  const prompt = previewCoverLetterPrompt(instructions);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <CollapsibleTrigger className="group flex min-h-8 items-center gap-1.5 rounded-md text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          <ChevronRight aria-hidden className="size-3.5 group-data-panel-open:rotate-90" />
          {open ? gt("Prompt") : gt("Show prompt")}
        </CollapsibleTrigger>
        {open && (
          <div className="ms-auto flex max-w-full flex-wrap items-center gap-1">
            {failed && (
              <span role="alert" className="text-xs text-destructive">
                {gt("Copy failed")}
              </span>
            )}
            <Button
              size="icon-sm"
              variant="ghost-muted"
              aria-label={isCopied ? gt("Copied") : gt("Copy original prompt")}
              title={gt("Copy original prompt")}
              onClick={() => copyToClipboard(prompt.text, undefined)}
            >
              {isCopied ? <Check /> : <Copy />}
            </Button>
          </div>
        )}
      </div>
      <CollapsiblePanel animate={false}>
        <section className="pt-2 pb-1.5" aria-label={gt("Prompt preview")}>
          <pre className="m-0 rounded-lg bg-code p-3 font-mono text-xs leading-5 whitespace-pre-wrap wrap-anywhere select-text">
            <span lang="en">{prompt.rules}</span>
            {prompt.user && (
              <span className="text-success-foreground">
                {"\n\n"}
                {prompt.user}
              </span>
            )}
            {"\n\n"}
            <Placeholders data={prompt.data} />
          </pre>
        </section>
      </CollapsiblePanel>
    </Collapsible>
  );
}
