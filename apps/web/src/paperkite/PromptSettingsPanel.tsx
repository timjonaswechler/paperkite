import {
  jobPostingPrompt,
  previewChatPrompt,
  previewImportPrompt,
  previewTailorPrompt,
} from "@paperkite/core/ApplicationPrompts";
import { previewCoverLetterPrompt } from "@paperkite/core/CoverPrompt";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { Eye, EyeOff, LockKeyhole, Pencil, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { FoldedSettingsSection } from "../components/settings/FoldedSettingsSection";
import { useSettingsScope } from "../components/settings/SettingsScopeContext";
import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
  useSettingsSearchTargetId,
} from "../components/settings/settingsLayout";
import { useSearchableSetting } from "../components/settings/settingsSearch";
import { useScopedSettings } from "../components/settings/useScopedSettings";
import { Button } from "../components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Spinner } from "../components/ui/spinner";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { normalizeSearchText } from "../lib/utils";
import { useAnalysisSettings } from "./documents/DocumentAnalysisRow";
import { DocumentSearch } from "./documents/DocumentList";
import { PromptText } from "./PromptText";
import { promptSettings } from "./promptSettings";
import { TitlePromptContent, useTitleTemplates } from "./TitlePromptPreview";

type Task = (typeof promptSettings)[number];

function Original({ children }: { children: ReactNode }) {
  const gt = useGT();
  const [shown, setShown] = useState(false);
  return (
    <SettingsRow
      className="rounded-none"
      title={gt("Original prompt")}
      description={shown ? undefined : gt("Exact wording with placeholders for personal data.")}
      control={
        <Button size="sm" variant="outline" aria-expanded={shown} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff /> : <Eye />}
          {shown ? gt("Hide") : gt("Show")}
        </Button>
      }
    >
      {shown && <div className="mt-2 min-w-0 space-y-2 pb-3">{children}</div>}
    </SettingsRow>
  );
}

function DocumentPrompt({
  importing,
  selectedModel = false,
}: {
  importing: boolean;
  selectedModel?: boolean;
}) {
  const gt = useGT();
  const [kind, setKind] = useState<"cv" | "cover">("cv");
  const [extra, setExtra] = useState(importing ? selectedModel : true);
  const variants = [
    { value: "cv", label: gt("CV") },
    { value: "cover", label: gt("Cover letter") },
  ] as const;
  const options = [
    {
      value: "default",
      label: importing ? gt("Codex (default)") : gt("Without professional background"),
    },
    {
      value: "extra",
      label: importing ? gt("Selected model") : gt("With professional background"),
    },
  ] as const;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Select
          items={variants}
          value={kind}
          onValueChange={(next) => {
            if (next) setKind(next);
          }}
        >
          <SelectTrigger size="sm" aria-label={gt("Document type")}>
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {variants.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <Select
          items={options}
          value={extra ? "extra" : "default"}
          onValueChange={(next) => {
            if (next) setExtra(next === "extra");
          }}
        >
          <SelectTrigger size="sm" aria-label={gt("Preview variant")}>
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {options.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>
      <PromptText
        label={gt("Original prompt")}
        text={importing ? previewImportPrompt(kind, extra) : previewTailorPrompt(kind, extra)}
      />
    </>
  );
}

function Preferences({ cover, instructions }: { cover: boolean; instructions: string }) {
  const gt = useGT();
  const { scope } = useSettingsScope();
  return (
    <SettingsRow
      className="rounded-none"
      title={gt("Your instructions")}
      description={
        <span className="whitespace-pre-wrap wrap-anywhere">
          {instructions || gt("No custom instructions")}
        </span>
      }
      status={!cover && scope.kind === "project" ? scope.project.displayName : undefined}
      control={
        <Button
          size="sm"
          variant="outline"
          render={
            cover ? (
              <Link
                to="/settings/document-templates"
                hash="cover-letter-instructions"
                hashScrollIntoView={false}
              />
            ) : (
              <Link
                to="/settings/threads"
                hash="thread-title-instructions"
                hashScrollIntoView={false}
              />
            )
          }
        >
          <Pencil />
          {gt("Edit")}
        </Button>
      }
    />
  );
}

type AnalysisSource = Pick<ReturnType<typeof useAnalysisSettings>, "value" | "reload">;

function ImportRows({ data }: { data: ReactNode }) {
  const source = useAnalysisSettings();
  return <AnalysisRows source={source} cover={false} data={data} />;
}

function AnalysisRows({
  cover,
  data,
  source: { value, reload },
}: {
  cover: boolean;
  data: ReactNode;
  source: AnalysisSource;
}) {
  const gt = useGT();
  if (value === undefined)
    return (
      <div className="flex justify-center p-3">
        <Spinner />
      </div>
    );
  if (!value)
    return (
      <SettingsRow
        className="rounded-none"
        title={gt("Could not load the prompt.")}
        control={
          <Button size="sm" variant="outline" onClick={reload}>
            {gt("Try again")}
          </Button>
        }
      />
    );
  const instructions = value.instructions ?? "";
  return (
    <>
      {cover && <Preferences cover instructions={instructions} />}
      {data}
      <Original>
        {cover ? (
          <PromptText label={gt("Original prompt")} text={previewCoverLetterPrompt(instructions)} />
        ) : (
          <DocumentPrompt importing selectedModel={value.selection !== null} />
        )}
      </Original>
    </>
  );
}

type PromptSources = {
  cover: AnalysisSource;
  titles: ReturnType<typeof useTitleTemplates>;
  instructions: string;
};

// Search the same variants that can be displayed. No query or application content goes to the server.
const documentKinds = ["cv", "cover"] as const;
const originals = {
  "prompt-job": jobPostingPrompt(JSON.stringify("{{posting}}")),
  "prompt-context": previewChatPrompt(),
  "prompt-import": documentKinds
    .flatMap((kind) => [previewImportPrompt(kind, false), previewImportPrompt(kind, true)])
    .join(" "),
  "prompt-tailor": documentKinds.map((kind) => previewTailorPrompt(kind, true)).join(" "),
};
function searchableText(id: Task["id"], { cover, titles, instructions }: PromptSources) {
  switch (id) {
    case "prompt-cover":
      return previewCoverLetterPrompt(cover.value?.instructions ?? "");
    case "prompt-title":
      return [
        instructions,
        ...Object.values(titles.templates ?? {}).map((t) => (instructions ? t.custom : t.standard)),
      ].join(" ");
    default:
      return originals[id];
  }
}

function PromptRows({ task, sources }: { task: Task; sources: PromptSources }) {
  const gt = useGT();
  const m = useMessages();
  const { instructions, titles, cover } = sources;
  const data = (
    <SettingsRow className="rounded-none" title={gt("Data sent")} description={m(task.data)} />
  );
  if (task.id === "prompt-cover") return <AnalysisRows cover source={cover} data={data} />;
  if (task.id === "prompt-import") return <ImportRows data={data} />;
  return (
    <>
      {task.id === "prompt-title" && <Preferences cover={false} instructions={instructions} />}
      {data}
      <Original>
        {task.id === "prompt-title" ? (
          <TitlePromptContent source={titles} custom={!!instructions} instructions={instructions} />
        ) : task.id === "prompt-tailor" ? (
          <DocumentPrompt importing={false} />
        ) : (
          <PromptText label={gt("Original prompt")} text={originals[task.id]} />
        )}
      </Original>
    </>
  );
}

function PromptList() {
  const gt = useGT();
  const m = useMessages();
  const cover = useAnalysisSettings("cover");
  const titles = useTitleTemplates();
  const instructions = useScopedSettings((settings) => settings.threadTitleInstructions.trim());
  const sources = { cover, titles, instructions };
  const [query, setQuery] = useState("");
  const target = useSettingsSearchTargetId();
  if (target && query) setQuery("");
  const [initialTarget] = useState(target);
  const spacious = useMediaQuery("sm");
  const words = normalizeSearchText(query).split(" ");
  const results = !query
    ? promptSettings
    : promptSettings.filter((task) => {
        const text = normalizeSearchText(
          [task.title, task.summary, task.rule, task.data]
            .map((s) => m(s))
            .concat(searchableText(task.id, sources))
            .join(" "),
        );
        return words.every((word) => text.includes(word));
      });
  return (
    <>
      <div className="flex min-w-0 items-center gap-2 pb-2">
        <DocumentSearch
          label={gt("Search prompts")}
          placeholder={gt("Search prompts")}
          value={query}
          onChange={setQuery}
        />
        {query && (
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={gt("Clear search")}
            onClick={() => setQuery("")}
          >
            <X />
          </Button>
        )}
      </div>
      <div className="space-y-2.5">
        {results.map((task) => (
          <FoldedSettingsSection
            key={task.id}
            id={task.id}
            title={m(task.title)}
            summary={spacious ? m(task.summary) : null}
            defaultOpen={
              task.id === "prompt-cover" && (!initialTarget || initialTarget === "prompts")
            }
          >
            <SettingsRow
              className="rounded-none"
              title={
                <span className="inline-flex items-center gap-1.5">
                  {gt("Paperkite instructions")}
                  <LockKeyhole
                    className="size-3.5 text-muted-foreground"
                    aria-label={gt("Read only")}
                  />
                </span>
              }
              description={m(task.rule)}
            />
            <PromptRows task={task} sources={sources} />
          </FoldedSettingsSection>
        ))}
        {!results.length && (
          <p role="status" className="py-6 text-center text-sm text-muted-foreground">
            {gt("No matching prompts")}
          </p>
        )}
      </div>
    </>
  );
}

export function PromptSettingsPanel() {
  const setting = useSearchableSetting();
  return (
    <SettingsPageContainer>
      <SettingsSection {...setting("prompts")} variant="plain">
        <PromptList />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
