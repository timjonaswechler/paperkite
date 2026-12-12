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
  return (
    <SettingsPageContainer>
      <SettingsSection title={gt("This device")}>
        <SettingsRow title={server.label ?? gt("This server")} />
        <SettingsRow
          title={gt("Use Paperkite in another app (MCP)")}
          control={
            <Button onClick={() => openUseInAnotherApp()}>
              <T>Connect</T>
            </Button>
          }
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
