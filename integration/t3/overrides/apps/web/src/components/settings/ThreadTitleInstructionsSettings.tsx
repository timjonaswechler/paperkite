import { PromptLink } from "../../paperkite/PromptLink";
import { useGT } from "gt-react";
import { useState } from "react";
import { TitlePromptPreview } from "../../paperkite/TitlePromptPreview";
import { Textarea } from "../ui/textarea";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
export function ThreadTitleInstructionsSettings() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const { target } = useSettingsScope();
  const scopeKey = target?.projectId ?? "server";
  const [customDraft, setCustomDraft] = useState<boolean | null>(null);
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["threadTitleInstructions"]);
  return (
    <SettingsRow
      serverScoped
      settingKeys={["threadTitleInstructions"]}
      {...searchableSetting("thread-title-instructions")}
      control={<PromptLink target="prompt-title" />}
      description={gt(
        "Your instructions take precedence when they conflict with the built-in prompt.",
      )}
      resetAction={
        mixed || settings.threadTitleInstructions !== "" ? (
          <SettingResetButton
            ariaLabel={gt("Reset thread title instructions to default")}
            onClick={() => updateSettings({ threadTitleInstructions: "" })}
          />
        ) : null
      }
    >
      <div className="mt-2 space-y-3 pb-3.5">
        <TitlePromptPreview
          custom={customDraft ?? (!mixed && settings.threadTitleInstructions.trim() !== "")}
        />
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">{gt("Your instructions")}</span>
          <Textarea
            key={`${scopeKey}:${mixed}:${settings.threadTitleInstructions}`}
            aria-label={gt("Thread title instructions")}
            onChange={(event) => {
              setCustomDraft(event.target.value.trim() !== "");
            }}
            rows={4}
            defaultValue={mixed ? "" : settings.threadTitleInstructions}
            placeholder={
              mixed
                ? gt("Mixed. Enter instructions to apply to all selected targets.")
                : gt("Keep titles to a few words. Lead with the main subject.")
            }
            onBlur={(event) => {
              const value = event.target.value.trim();
              if (customDraft !== null && (mixed || value !== settings.threadTitleInstructions))
                updateSettings({ threadTitleInstructions: value });
              setCustomDraft(null);
            }}
          />
        </label>
      </div>
    </SettingsRow>
  );
}
