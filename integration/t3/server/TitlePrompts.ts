import type { TitlePrompts } from "@paperkite/contracts/titlePrompts";
import { buildThreadTitlePrompt } from "@t3tools/provider-core/server/textGenerationPrompts";

function template(regenerate: boolean, fork: boolean) {
  const input = {
    projectTitle: "{{project}}",
    message: regenerate ? "{{conversation}}" : "{{message}}",
    previousTitle: regenerate ? "{{previousTitle}}" : undefined,
    forkSource: fork ? { title: "{{sourceTitle}}", history: "{{sourceHistory}}" } : undefined,
  };
  return {
    standard: buildThreadTitlePrompt(input).prompt,
    custom: buildThreadTitlePrompt({ ...input, instructions: "{{instructions}}" }).prompt,
  };
}

// Only synthetic inputs belong in the settings preview. No project, thread or provider is read.
export const titlePrompts: TitlePrompts = {
  initial: template(false, false),
  regenerate: template(true, false),
  fork: template(false, true),
  regenerateFork: template(true, true),
};
