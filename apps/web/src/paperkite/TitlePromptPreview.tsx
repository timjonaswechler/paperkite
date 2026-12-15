import { TitlePrompts } from "@paperkite/contracts/titlePrompts";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { T, useGT } from "gt-react";
import { ChevronRightIcon, LockKeyholeIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../components/ui/collapsible";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Spinner } from "../components/ui/spinner";
import { Textarea } from "../components/ui/textarea";
import { runtime } from "../lib/runtime";

function PromptContent({ custom }: { custom: boolean }) {
  const gt = useGT();
  const [mode, setMode] = useState<keyof TitlePrompts>("initial");
  const [templates, setTemplates] = useState<TitlePrompts | null>();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- request the fixed templates only while the preview is open
  useEffect(() => {
    if (templates !== undefined) return;
    const controller = new AbortController();
    void runtime
      .runPromise(
        HttpClient.get("/api/paperkite/prompts/thread-title").pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap(HttpClientResponse.schemaBodyJson(TitlePrompts)),
        ),
        { signal: controller.signal },
      )
      .then(
        (data) => {
          if (!controller.signal.aborted) setTemplates(data);
        },
        () => {
          if (!controller.signal.aborted) setTemplates(null);
        },
      );
    return () => controller.abort();
  }, [templates]);

  if (templates === undefined) return <Spinner />;
  if (templates === null)
    return (
      <div role="alert" className="flex items-center gap-2 text-sm">
        <T>Could not load the prompt.</T>
        <Button variant="outline" size="sm" onClick={() => setTemplates(undefined)}>
          <T>Try again</T>
        </Button>
      </div>
    );
  const modes = [
    { value: "initial", label: gt("New title") },
    { value: "regenerate", label: gt("Regenerate title") },
    { value: "fork", label: gt("New title for a fork") },
    { value: "regenerateFork", label: gt("Regenerate title for a fork") },
  ] as const;
  return (
    <div className="space-y-2">
      <Select
        items={modes}
        value={mode}
        onValueChange={(value) => {
          if (value) setMode(value);
        }}
      >
        <SelectTrigger size="sm" aria-label={gt("Title prompt variant")}>
          <SelectValue />
        </SelectTrigger>
        <SelectPopup>
          {modes.map(({ label, value }) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      <p className="text-xs leading-normal text-muted-foreground">
        <T>Original wording. Placeholders stand in for private content.</T>
      </p>
      <Textarea
        key={mode}
        lang="en"
        size="sm"
        rows={6}
        readOnly
        aria-label={gt("Built-in prompt")}
        value={custom ? templates[mode].custom : templates[mode].standard}
      />
    </div>
  );
}

export function TitlePromptPreview({ custom }: { custom: boolean }) {
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex w-full items-center gap-1.5 py-1 text-left text-sm text-muted-foreground hover:text-foreground">
        <ChevronRightIcon className="size-3.5 group-data-panel-open:rotate-90" />
        <T>Built-in prompt</T>
        <LockKeyholeIcon className="size-3.5" />
      </CollapsibleTrigger>
      <CollapsiblePanel className="mt-2">
        <PromptContent custom={custom} />
      </CollapsiblePanel>
    </Collapsible>
  );
}
