import { m } from "../i18n/messages";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { AuthOrchestrationOperateScope, type EditorId } from "@t3tools/contracts/single-server";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/single-server/state/runtime";
import { T, useGT, Var } from "gt-react";
import { useOpenInPreferredEditor } from "../editorPreferences";
import { useServerScope } from "../state/session";
import { Button } from "./ui/button";
import { stackedThreadToast, toastManager } from "./ui/toast";
export function KeybindingsConfigWarning({
  message,
  configPath,
  availableEditors,
}: {
  message: string;
  configPath: string | null;
  availableEditors: readonly EditorId[];
}) {
  const gt = useGT();
  const canOpenEditor = useServerScope(AuthOrchestrationOperateScope);
  const openInEditor = useOpenInPreferredEditor(availableEditors);
  return (
    <>
      {message}
      <span className="mt-2 flex justify-end">
        <Button
          size="xs"
          variant="outline"
          disabled={!canOpenEditor || !configPath || availableEditors.length === 0}
          onClick={async () => {
            if (!configPath) return;
            const result = await openInEditor(configPath);
            if (result._tag === "Success") return;
            const error = squashAtomCommandFailure(result);
            toastManager.add(
              stackedThreadToast({
                type: "error",
                title: gt("Unable to open keybindings file"),
                description: thrownErrorMessage(error, m) ?? gt("Unknown error opening file."),
              }),
            );
          }}
        >
          <T>
            Open <Var>keybindings.json</Var>
          </T>
        </Button>
      </span>
    </>
  );
}
