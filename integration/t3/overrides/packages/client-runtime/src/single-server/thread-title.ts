import { assistantCitationsToPlainText } from "@t3tools/shared/single-server/assistantCitations";
import { replaceComposerContextReferences } from "@t3tools/shared/single-server/composerContextReferences";
import { makeThreadTitleHelpers } from "../core/threadTitle.ts";
export type { ThreadTitleSeedInput } from "../core/threadTitle.ts";
export const { threadTitleTextFromPrompt, deriveThreadTitleSeed } = makeThreadTitleHelpers({
  citationText: assistantCitationsToPlainText,
  replaceReferences: replaceComposerContextReferences,
});
