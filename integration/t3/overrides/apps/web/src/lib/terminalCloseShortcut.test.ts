import { expect, it, vi } from "vite-plus/test";
import type { ResolvedKeybindingsConfig } from "@t3tools/contracts";

import {
  preventRepeatedTerminalCloseShortcut,
  preventTerminalCloseShortcut,
} from "./terminalCloseShortcut";

const savedBindings = [
  {
    command: "terminal.close",
    shortcut: {
      key: "w",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      modKey: true,
    },
    whenAst: { type: "identifier", name: "terminalFocus" },
  },
] satisfies ResolvedKeybindingsConfig;

it.each([
  { platform: "Linux x86_64", metaKey: false, ctrlKey: true },
  { platform: "MacIntel", metaKey: true, ctrlKey: false },
])(
  "leaves browser shortcuts untouched by retired terminal bindings on $platform",
  ({ platform, ...modifiers }) => {
    for (const [key, repeat] of [
      ["w", false],
      ["w", true],
      ["q", true],
    ] as const) {
      const event = {
        key,
        code: key === "w" ? "KeyW" : "KeyQ",
        ...modifiers,
        shiftKey: false,
        altKey: false,
        repeat,
        preventDefault: vi.fn(),
      };
      expect(preventTerminalCloseShortcut(event, savedBindings, platform)).toBe(false);
      expect(preventRepeatedTerminalCloseShortcut(event, savedBindings, platform)).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
  },
);
