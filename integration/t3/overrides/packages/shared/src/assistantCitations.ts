import { AssistantCitation } from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { createAssistantCitationCodec } from "./assistantCitationCodec.ts";
export * from "./assistantTextSelector.ts";
const decode = Schema.decodeUnknownOption(AssistantCitation);
export const {
  withAssistantCitationComment,
  formatAssistantCitationHref,
  parseAssistantCitationHref,
  assistantCitationLabel,
  serializeAssistantCitation,
  collectAssistantCitations,
  assistantCitationsToPlainText,
  expandAssistantCitationsForProvider,
  renderAssistantCitationsAsText,
} = createAssistantCitationCodec<AssistantCitation>({
  version: "v1",
  idParts: 3,
  pathParts: (citation) => [citation.environmentId, citation.threadId, citation.messageId],
  input: (ids, fields) => ({
    version: 1,
    environmentId: ids[0],
    threadId: ids[1],
    messageId: ids[2],
    ...fields,
  }),
  decode: (input) => Option.getOrNull(decode(input)),
});
