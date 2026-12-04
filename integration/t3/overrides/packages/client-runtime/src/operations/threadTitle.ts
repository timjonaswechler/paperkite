import { assistantCitationsToPlainText } from "@t3tools/shared/assistantCitations";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { makeThreadTitleHelpers } from "../core/threadTitle.ts";
export type { ThreadTitleSeedInput } from "../core/threadTitle.ts";
export const { threadTitleTextFromPrompt } = makeThreadTitleHelpers({
  citationText: assistantCitationsToPlainText,
  replaceReferences: replaceComposerContextReferences,
});
