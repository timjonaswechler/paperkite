import {
  AuthOrchestrationOperateScope,
  type EditorId,
  type ResolvedKeybindingsConfig,
} from "@t3tools/contracts/single-server";
import { msg } from "gt-react";
import { useEffect } from "react";
import { usePreferredEditor } from "../../editorPreferences";
import { editorLabelForPlatform } from "../../editorLabels";
import { isOpenFavoriteEditorShortcut } from "../../keybindings";
import { m } from "../../i18n/messages";
import { announce } from "../../lib/announce";
import { useServerConfig } from "../../state/server";
import { readServerScope } from "../../state/session";
import { serverEditorPlatform } from "./OpenInPicker.logic";
import { registerCommands } from "../../shortcuts/dispatcher";
import { shellCommands } from "../../state/shell";
import { useAtomCommand } from "../../state/use-atom-command";

/** Marks an OpenInPicker's primary button as the target of `editor.openFavorite`. */
export const OPEN_FAVORITE_EDITOR_ATTRIBUTE = "data-open-favorite-editor";

/**
 * `editor.openFavorite` presses the marked OpenInPicker primary button, so the shortcut opens
 * exactly what the button on screen would. A missing or disabled button leaves the chord to the
 * bubble-phase fallback below. Capture phase, so a focused terminal does not swallow the chord.
 */
export function registerOpenFavoriteEditorCommand(): () => void {
  return registerCommands(
    {
      "editor.openFavorite": (event) => {
        if (event.repeat) return false;
        const button = [
          ...document.querySelectorAll<HTMLButtonElement>(`[${OPEN_FAVORITE_EDITOR_ATTRIBUTE}]`),
        ].at(-1);
        if (button === undefined || button.disabled) return false;
        event.preventDefault();
        button.click();
      },
    },
    {
      capture: true,
    },
  );
}
export function useOpenFavoriteEditorShortcut({
  enabled,
  keybindings,
  availableEditors,
  openInCwd,
}: {
  enabled: boolean;
  keybindings: ResolvedKeybindingsConfig;
  availableEditors: ReadonlyArray<EditorId>;
  openInCwd: string | null;
}) {
  const openInEditorMutation = useAtomCommand(shellCommands.openInEditor, "open in editor");
  const platform = serverEditorPlatform(useServerConfig()?.environment.platform.os);
  const [preferredEditor] = usePreferredEditor(availableEditors);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes a window keydown listener for the open-in-editor shortcut while enabled
  useEffect(() => {
    if (!enabled) return;
    const handler = (event: globalThis.KeyboardEvent) => {
      if (
        event.repeat ||
        event.defaultPrevented ||
        !isOpenFavoriteEditorShortcut(event, keybindings)
      )
        return;
      if (!openInCwd || !preferredEditor || !readServerScope(AuthOrchestrationOperateScope)) return;
      event.preventDefault();
      const label = editorLabelForPlatform(preferredEditor, platform);
      void openInEditorMutation({
        cwd: openInCwd,
        editor: preferredEditor,
      }).then((result) => {
        if (result._tag === "Success")
          announce(
            m(
              msg("Opened in {editor}", {
                editor: label,
              }),
            ),
          );
      });
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [enabled, keybindings, openInCwd, openInEditorMutation, preferredEditor, platform]);
}
