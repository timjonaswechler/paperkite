import { expect, it } from "@effect/vitest";
import { TitlePrompts } from "@paperkite/contracts/titlePrompts";
import { buildThreadTitlePrompt } from "@t3tools/provider-core/server/textGenerationPrompts";
import * as Schema from "effect/Schema";
import { titlePrompts } from "./TitlePrompts.ts";

const decodeTemplates = Schema.decodeSync(TitlePrompts);

it("matches the provider prompt for each title operation without exposing conversation data", () => {
  const templates = decodeTemplates(titlePrompts);
  for (const [mode, regenerate, fork] of [
    ["initial", false, false],
    ["regenerate", true, false],
    ["fork", false, true],
    ["regenerateFork", true, true],
  ] as const) {
    for (const instructions of ["", "Use German titles."]) {
      const shown = instructions ? templates[mode].custom : templates[mode].standard;
      const actual = buildThreadTitlePrompt({
        projectTitle: "Example project",
        message: "Private test content",
        previousTitle: regenerate ? "Previous" : undefined,
        forkSource: fork ? { title: "Source", history: "Prior messages" } : undefined,
        instructions,
      }).prompt;
      expect(shown).not.toContain("Private test content");
      expect(
        shown
          .replace("{{project}}", "Example project")
          .replace("{{previousTitle}}", "Previous")
          .replace("{{sourceTitle}}", "Source")
          .replace("{{sourceHistory}}", "Prior messages")
          .replace(regenerate ? "{{conversation}}" : "{{message}}", "Private test content")
          .replace("{{instructions}}", instructions),
      ).toBe(actual);
    }
  }
});
