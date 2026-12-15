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
import { runtime } from "../lib/runtime";
import { PromptText } from "./PromptText";

export function useTitleTemplates() {
  const [templates, setTemplates] = useState<TitlePrompts | null>();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- request the fixed templates only in the preview or the searchable prompt list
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

  return { templates, reload: () => setTemplates(undefined) };
}

export function TitlePromptContent({
  custom,
  instructions,
  source: { templates, reload },
}: {
  custom: boolean;
  instructions?: string;
  source: ReturnType<typeof useTitleTemplates>;
}) {
  const gt = useGT();
  const [mode, setMode] = useState<keyof TitlePrompts>("initial");
  if (templates === undefined) return <Spinner />;
  if (templates === null)
    return (
      <div role="alert" className="flex items-center gap-2 text-sm">
        <T>Could not load the prompt.</T>
        <Button variant="outline" size="sm" onClick={reload}>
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
      <PromptText
        label={gt("Built-in prompt")}
        text={
          custom
            ? templates[mode].custom.replace(
                "{{instructions}}",
                () => instructions ?? "{{instructions}}",
              )
            : templates[mode].standard
        }
      />
    </div>
  );
}

function BuiltInTitle({ custom }: { custom: boolean }) {
  const source = useTitleTemplates();
  return <TitlePromptContent custom={custom} source={source} />;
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
        <BuiltInTitle custom={custom} />
      </CollapsiblePanel>
    </Collapsible>
  );
}
