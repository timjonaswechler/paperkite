import { T } from "gt-react";

export function PromptText({ label, text }: { label: string; text: string }) {
  return (
    <>
      <p className="text-xs leading-normal text-muted-foreground">
        <T>Original wording. Placeholders stand in for private content.</T>
      </p>
      <section aria-label={label}>
        <p
          lang="en"
          className="select-text text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere"
        >
          {text}
        </p>
      </section>
    </>
  );
}
