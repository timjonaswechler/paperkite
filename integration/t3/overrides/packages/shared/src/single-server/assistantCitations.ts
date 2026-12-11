import { AssistantCitation } from "@t3tools/contracts/single-server";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { createAssistantCitationCodec } from "../assistantCitationCodec.ts";
export * from "../assistantTextSelector.ts";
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
} = createAssistantCitationCodec<AssistantCitation>({
  version: "v2",
  idParts: 2,
  pathParts: (citation) => [citation.threadId, citation.messageId],
  input: (ids, fields) => ({ version: 2, threadId: ids[0], messageId: ids[1], ...fields }),
  decode: (input) => Option.getOrNull(decode(input)),
});
