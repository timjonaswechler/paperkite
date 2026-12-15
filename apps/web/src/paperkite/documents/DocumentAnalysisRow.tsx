import type { AnalysisSettings } from "@paperkite/contracts/documents";
import { ProviderInstanceId, type ModelSelection } from "@t3tools/contracts/single-server";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";
import { ProviderModelPicker } from "../../components/chat/ProviderModelPicker";
import { TraitsPicker } from "../../components/chat/TraitsPicker";
import { useOptionalSettingsScope } from "../../components/settings/SettingsScopeContext";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingsRow,
} from "../../components/settings/settingsLayout";
import { useScopedSettings } from "../../components/settings/useScopedSettings";
import { useScopedModelDisabledReason } from "../../components/settings/useScopedModelAvailability";
import { Button } from "../../components/ui/button";
import { Switch } from "../../components/ui/switch";
import { Spinner } from "../../components/ui/spinner";
import {
  getTextGenerationModelOptionsByInstance,
  resolveAppModelSelectionState,
} from "../../modelSelection";
import { useServerProviders } from "../../state/environments";
import { useTextGenerationTargets } from "../../textGenerators";
import { requestDocument } from "./documentApi";
import { useDocumentActions } from "./Controls";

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

export function DocumentAnalysisRow({ purpose }: { purpose?: "cover" }) {
  const gt = useGT();
  const scope = useOptionalSettingsScope();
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
    if (response.type === "settings") setValue(response.settings);
  };
  const title = purpose
    ? gt("Draft cover letters for new applications")
    : gt("Document analysis model");
  return (
    <SettingsRow
      title={title}
      serverScoped
      description={
        purpose
          ? gt(
              "After you create an application, the model uses the job posting, professional profile and saved CV to draft a letter for review. Charges may apply.",
            )
          : value?.enabled === false
            ? gt("Assign fields manually when importing a template.")
            : gt("On request, the model suggests profile fields for both CVs and cover letters.")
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
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setValue(undefined);
                setError("");
              }}
            >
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
                disabled={busy}
                onCheckedChange={(enabled) => void save({ ...value, enabled })}
              />
            </>
          )}
        </div>
      }
    />
  );
}
