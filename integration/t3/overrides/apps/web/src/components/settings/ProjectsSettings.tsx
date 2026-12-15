import { useGT } from "gt-react";

import { Button } from "../ui/button";
import { ProjectSettingsPanel } from "./ProjectSettingsPanel";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsScopeNotice } from "./SettingsScopeNotice";
import { SettingsPageContainer } from "./settingsLayout";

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
    <SettingsScopeNotice target="project">
      {gt("Choose a project to view its folder and manage its name, icon, model and actions.")}
    </SettingsScopeNotice>
  );
}
