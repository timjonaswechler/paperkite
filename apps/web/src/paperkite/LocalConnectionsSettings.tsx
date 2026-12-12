import { AuthAccessWriteScope } from "@t3tools/contracts";
import { useState } from "react";
import { Switch } from "../components/ui/switch";
import { useUpdatePrimarySettings } from "../hooks/useSettings";
import { useServerScope } from "../state/session";
import { T, useGT } from "gt-react";
import { Button } from "../components/ui/button";
import { openUseInAnotherApp } from "../components/mcp/UseInAnotherAppDialog";
import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "../components/settings/settingsLayout";
import { useServer } from "../state/environments";

export function LocalConnectionsSettings(_props: { readonly view: "environments" | "access" }) {
  const gt = useGT();
  const server = useServer();
  const enabled = server.serverConfig?.settings.publicMcpEnabled;
  const canWrite = useServerScope(AuthAccessWriteScope);
  const updateSettings = useUpdatePrimarySettings();
  const [saving, setSaving] = useState(false);
  const title = gt("Use Paperkite in another app (MCP)");
  return (
    <SettingsPageContainer>
      <SettingsSection title={gt("This device")}>
        <SettingsRow title={server.label ?? gt("This server")} />
        <SettingsRow
          title={title}
          description={gt(
            "When enabled, anyone who can reach the MCP link can run commands and edit files without signing in.",
          )}
          control={
            <div className="flex items-center gap-3">
              {enabled && (
                <Button variant="outline" size="sm" onClick={openUseInAnotherApp}>
                  <T>Connect</T>
                </Button>
              )}
              <Switch
                aria-label={title}
                checked={enabled === true}
                disabled={!canWrite || enabled === undefined || saving}
                onCheckedChange={(checked) => {
                  setSaving(true);
                  const finish = () => setSaving(false);
                  updateSettings(
                    { publicMcpEnabled: checked },
                    { onSaved: finish, onFailed: finish },
                  );
                }}
              />
            </div>
          }
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
