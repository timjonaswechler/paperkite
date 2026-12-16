import { useGT } from "gt-react";

import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { resolvePastedPath } from "@t3tools/shared/path";
import { DraftInput } from "../ui/draft-input";
import { useSearchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";
import { Button } from "../ui/button";
import { ProjectSettingsPanel } from "./ProjectSettingsPanel";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsScopeNotice } from "./SettingsScopeNotice";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsSection,
  SettingsRow,
} from "./settingsLayout";

function NewProjectSettings() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const mixedAddProjectBaseDirectory = useScopedSettingsMixed(["addProjectBaseDirectory"]);
  return (
    <SettingsSection id="new-projects" title={gt("New projects")}>
      <SettingsRow
        serverScoped
        settingKeys={["addProjectBaseDirectory"]}
        {...setting("add-project-starts-in")}
        description={gt("Defaults to {defaultPath}. Leave empty to use {homePath}.", {
          defaultPath: DEFAULT_UNIFIED_SETTINGS.addProjectBaseDirectory,
          homePath: "~/",
        })}
        resetAction={
          settings.addProjectBaseDirectory !== DEFAULT_UNIFIED_SETTINGS.addProjectBaseDirectory ? (
            <SettingResetButton
              ariaLabel={gt("Reset add project base directory to default")}
              onClick={() =>
                updateSettings({
                  addProjectBaseDirectory: DEFAULT_UNIFIED_SETTINGS.addProjectBaseDirectory,
                })
              }
            />
          ) : null
        }
        control={
          <DraftInput
            size="sm"
            className="w-full sm:w-72"
            value={mixedAddProjectBaseDirectory ? "" : settings.addProjectBaseDirectory}
            onCommit={(next) => updateSettings({ addProjectBaseDirectory: next })}
            normalizeDraft={resolvePastedPath}
            placeholder={mixedAddProjectBaseDirectory ? gt("Mixed") : "~/"}
            spellCheck={false}
            aria-label={gt("Add project base directory")}
          />
        }
      />
    </SettingsSection>
  );
}

export function ProjectsSettings() {
  const gt = useGT();
  const { scope, selectScope } = useSettingsScope();
  if (scope.kind === "unavailable") {
    return (
      <SettingsPageContainer>
        <p role="status" className="text-sm text-muted-foreground">
          {scope.message}
        </p>
        <div>
          <Button variant="outline" size="xs" onClick={() => selectScope({})}>
            {gt("Defaults")}
          </Button>
        </div>
      </SettingsPageContainer>
    );
  }
  return scope.kind === "project" ? (
    <ProjectSettingsPanel projectKey={scope.project.projectKey} />
  ) : (
    <SettingsPageContainer>
      <NewProjectSettings />
      <SettingsScopeNotice inline target="project">
        {gt("Choose a project to view its folder and manage its name, icon, model and actions.")}
      </SettingsScopeNotice>
    </SettingsPageContainer>
  );
}
