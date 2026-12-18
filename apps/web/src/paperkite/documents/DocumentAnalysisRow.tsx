import { coverInstructionsLimit, type AnalysisSettings } from "@paperkite/contracts/documents";
import { ProviderInstanceId, type ModelSelection } from "@t3tools/contracts/single-server";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";
import { useAppRouteModalCloseGuard } from "../../components/AppRouteModal";
import { ProviderModelPicker } from "../../components/chat/ProviderModelPicker";
import { TraitsPicker } from "../../components/chat/TraitsPicker";
import { AdvancedSettings } from "../../components/settings/AdvancedSettings";
import { useOptionalSettingsScope } from "../../components/settings/SettingsScopeContext";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingResetButton,
  SettingsRow,
} from "../../components/settings/settingsLayout";
import { useSearchableSetting } from "../../components/settings/settingsSearch";
import { useScopedSettings } from "../../components/settings/useScopedSettings";
import { useScopedModelDisabledReason } from "../../components/settings/useScopedModelAvailability";
import { Button } from "../../components/ui/button";
import { Switch } from "../../components/ui/switch";
import { Spinner } from "../../components/ui/spinner";
import { Textarea } from "../../components/ui/textarea";
import {
  getTextGenerationModelOptionsByInstance,
  resolveAppModelSelectionState,
} from "../../modelSelection";
import { useServerProviders } from "../../state/environments";
import { useTextGenerationTargets } from "../../textGenerators";
import { CoverPromptPreview } from "./CoverPromptPreview";
import { requestDocument } from "./documentApi";
import { useDocumentActions } from "./Controls";
import { useSettingsLeave } from "./useSettingsLeave";

function ModelControls({
  value,
  busy,
  change,
}: {
  value: AnalysisSettings["selection"];
  busy: boolean;
  change: (next: ModelSelection) => void;
}) {
  const gt = useGT();
  const settings = useScopedSettings();
  const selected = value
    ? { ...value, instanceId: ProviderInstanceId.make(value.instanceId) }
    : null;
  const serverProviders = useServerProviders();
  const { entries, providers } = useTextGenerationTargets({
    settings,
    providers: serverProviders.filter(
      (p) =>
        p.supportsTextGeneration !== false && (p.driver === "codex" || p.driver === "claudeAgent"),
    ),
    projectId: null,
    selections: [selected],
  });
  const choice = selected ?? resolveAppModelSelectionState(settings, providers);
  const entry = entries.find((e) => e.instanceId === choice.instanceId);
  const disabledReason = useScopedModelDisabledReason(settings, entries, true);
  const models = getTextGenerationModelOptionsByInstance(
    settings,
    providers,
    choice.instanceId,
    choice.model,
  );
  const fallback = gt("Codex (default)");
  if (!entries.some((e) => e.enabled && e.isAvailable))
    return (
      <span className="text-sm text-muted-foreground">
        {value ? gt("This model is unavailable.") : fallback}
      </span>
    );
  return (
    <>
      <ProviderModelPicker
        activeInstanceId={choice.instanceId}
        model={selected?.model ?? ""}
        lockedProvider={null}
        instanceEntries={entries}
        modelOptionsByInstance={models}
        triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
        {...(!selected ? { triggerLabel: fallback } : {})}
        disabled={busy}
        getModelDisabledReason={disabledReason}
        onInstanceModelChange={(id, model) => {
          if (!disabledReason(id, model)) change(pickModelSelection(choice, id, model));
        }}
      />
      {entry && selected && (
        <TraitsPicker
          provider={entry.driverKind}
          models={entry.models}
          model={selected.model}
          modelOptions={selected.options ?? []}
          allowPromptInjectedEffort={false}
          triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
          onModelOptionsChange={(options) => {
            if (!busy) change(createModelSelection(selected.instanceId, selected.model, options));
          }}
        />
      )}
    </>
  );
}

export function useAnalysisSettings(purpose?: "cover") {
  const [value, setValue] = useState<AnalysisSettings | null>();
  const { busy, run, error, setError } = useDocumentActions();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- read the server preference on entry and after an explicit retry
  useEffect(() => {
    if (value !== undefined) return;
    const abort = new AbortController();
    void requestDocument(
      { action: "analysisSettings", ...(purpose && { purpose }) },
      abort.signal,
    ).then((result) => {
      if (!abort.signal.aborted) setValue(result.type === "settings" ? result.settings : null);
    });
    return () => abort.abort();
  }, [value, purpose]);
  const save = async (settings: AnalysisSettings) => {
    const response = await run({
      action: "saveAnalysisSettings",
      settings,
      ...(purpose && { purpose }),
    });
    if (response.type !== "settings") return false;
    setValue(response.settings);
    return true;
  };
  const reload = () => {
    setValue(undefined);
    setError("");
  };
  return { purpose, value, busy, error, save, reload };
}

function ModelRow({
  state,
  id,
  onToggle,
  setupReady,
}: {
  state: ReturnType<typeof useAnalysisSettings>;
  id?: string | undefined;
  onToggle: (enabled: boolean) => void;
  setupReady?: boolean;
}) {
  const gt = useGT();
  const scope = useOptionalSettingsScope();
  const { purpose, value, busy, error, save, reload } = state;
  const title = !purpose
    ? gt("AI suggestions for template fields")
    : setupReady === undefined
      ? gt("Draft automatically for new applications")
      : gt("Draft cover letters for new applications");
  return (
    <SettingsRow
      id={id}
      title={title}
      serverScoped
      description={
        purpose
          ? setupReady === undefined
            ? gt("Each draft may incur charges.")
            : gt(
                "For each new application, the AI provider receives job details and qualifications. Each draft may incur charges.",
              )
          : value?.enabled === false
            ? gt("You can assign the fields yourself during import.")
            : gt(
                "The AI reads the template text only when you start field detection during import.",
              )
      }
      status={
        error && (
          <span role="alert" className="text-destructive">
            {error}
          </span>
        )
      }
      control={
        <div className="flex min-w-0 flex-wrap items-center gap-2 @min-[32rem]/settings-row:justify-end">
          {value === undefined ? (
            <Spinner />
          ) : !value || error ? (
            <Button variant="outline" size="sm" onClick={reload}>
              {gt("Reload")}
            </Button>
          ) : (
            <>
              {value.enabled && scope && (
                <ModelControls
                  value={value.selection}
                  busy={busy}
                  change={(selection) => void save({ ...value, selection })}
                />
              )}
              <Switch
                aria-label={title}
                checked={value.enabled}
                disabled={busy || (setupReady === false && !value.enabled)}
                onCheckedChange={onToggle}
              />
            </>
          )}
        </div>
      }
    />
  );
}

export function SetupCoverLetterRow({
  ready,
  state,
}: {
  ready: boolean;
  state: ReturnType<typeof useAnalysisSettings>;
}) {
  return (
    <ModelRow
      state={state}
      setupReady={ready}
      onToggle={(enabled) => {
        if (state.value) void state.save({ ...state.value, enabled });
      }}
    />
  );
}

export function DocumentAnalysisRow() {
  const state = useAnalysisSettings();
  return (
    <ModelRow
      state={state}
      id="template-analysis-model"
      onToggle={(enabled) => {
        if (state.value) void state.save({ ...state.value, enabled });
      }}
    />
  );
}

export function CoverLetterSettings() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const setting = searchableSetting("cover-letter-instructions");
  const state = useAnalysisSettings("cover");
  const { value, save, busy } = state;
  const [draft, setDraft] = useState<string | null>(null);
  const saved = value?.instructions ?? "";
  const text = draft ?? saved;
  const dirty = draft !== null && draft.trim() !== saved;
  const discard = () => setDraft(null);
  const { requestLeave, confirmation } = useSettingsLeave(
    dirty,
    busy,
    discard,
    gt("Unsaved changes"),
  );
  useAppRouteModalCloseGuard(requestLeave);
  const saveText = async (instructions: string) => {
    if (value && (await save({ ...value, instructions: instructions.trim() }))) discard();
  };
  return (
    <>
      <ModelRow
        state={state}
        id={value === null || value?.enabled === false ? setting.id : undefined}
        onToggle={(enabled) =>
          requestLeave(() => {
            if (value) void save({ ...value, enabled });
          })
        }
      />
      {value?.enabled && (
        <AdvancedSettings targetIds={[setting.id]}>
          <SettingsRow
            id={setting.id}
            title={gt("Your instructions")}
            className="rounded-none"
            serverScoped
            resetAction={
              saved && !dirty ? (
                <SettingResetButton
                  ariaLabel={gt("Reset cover letter instructions")}
                  disabled={busy}
                  onClick={() => void saveText("")}
                />
              ) : null
            }
          >
            <div className="mt-2 mb-2 space-y-2">
              <Textarea
                aria-label={setting.title}
                rows={2}
                maxLength={coverInstructionsLimit}
                value={text}
                disabled={busy}
                placeholder={gt("How should the cover letter sound?")}
                onChange={(event) => setDraft(event.target.value)}
              />
              {dirty && (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <span role="status" className="me-auto text-xs text-muted-foreground">
                    {gt("Unsaved changes")}
                  </span>
                  <Button size="sm" variant="ghost-muted" disabled={busy} onClick={discard}>
                    {gt("Discard")}
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => void saveText(text)}>
                    {gt("Save")}
                  </Button>
                </div>
              )}
              <CoverPromptPreview instructions={text} />
            </div>
          </SettingsRow>
        </AdvancedSettings>
      )}
      {confirmation}
    </>
  );
}
