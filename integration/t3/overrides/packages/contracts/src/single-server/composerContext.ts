import * as Schema from "effect/Schema";
import { strictStruct } from "./strictStruct.ts";
import {
  ForwardCompatibleArray,
  MessageId,
  NonNegativeInt,
  ThreadId,
  TurnItemId,
} from "../baseSchemas.ts";
import * as Native from "../composerContext.ts";
import {
  ASSISTANT_CITATION_CONTEXT_LENGTH,
  ASSISTANT_CITATION_MAX_COMMENT_LENGTH,
  ASSISTANT_CITATION_MAX_ID_LENGTH,
  ASSISTANT_CITATION_MAX_TEXT_LENGTH,
} from "../assistantCitations.ts";

export const AssistantCitation = Schema.Struct({
  version: Schema.Literal(2),
  threadId: ThreadId.check(Schema.isMaxLength(ASSISTANT_CITATION_MAX_ID_LENGTH)),
  messageId: MessageId.check(Schema.isMaxLength(ASSISTANT_CITATION_MAX_ID_LENGTH)),
  text: Schema.String.check(
    Schema.isNonEmpty(),
    Schema.isMaxLength(ASSISTANT_CITATION_MAX_TEXT_LENGTH),
  ),
  comment: Schema.optional(
    Schema.String.check(Schema.isMaxLength(ASSISTANT_CITATION_MAX_COMMENT_LENGTH)),
  ),
  start: NonNegativeInt.check(Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER)),
  end: NonNegativeInt.check(Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER)),
  prefix: Schema.String.check(Schema.isMaxLength(ASSISTANT_CITATION_CONTEXT_LENGTH)),
  suffix: Schema.String.check(Schema.isMaxLength(ASSISTANT_CITATION_CONTEXT_LENGTH)),
})
  .pipe(strictStruct)
  .check(
    Schema.makeFilter(
      (citation) => citation.end > citation.start && citation.text.trim().length > 0,
    ),
  );
export type AssistantCitation = typeof AssistantCitation.Type;

export const COMPOSER_CONTEXT_KINDS = [
  "image",
  "file",
  "terminal",
  "element",
  "preview-annotation",
  "review-comment",
  "mention",
  "skill",
  "thread",
  "response",
] as const;
export type KnownComposerContextKind = (typeof COMPOSER_CONTEXT_KINDS)[number];
export const ComposerContextKind = Native.ComposerContextKind.check(
  Schema.isPattern(/^(?!environment$)/),
);
export type ComposerContextKind = typeof ComposerContextKind.Type;
const label = Schema.String.check(Schema.isMaxLength(Native.COMPOSER_CONTEXT_LABEL_MAX_CHARS));
const recordBase = {
  version: Schema.Literal(1),
  contextId: Native.ComposerContextId,
  label,
} as const;
export const ThreadContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("thread"),
  threadId: ThreadId,
  title: label,
}).pipe(strictStruct);
export type ThreadContextRecord = typeof ThreadContextRecord.Type;
export const ResponseContextRecord = Schema.Struct({
  ...recordBase,
  kind: Schema.Literal("response"),
  citation: AssistantCitation,
  itemId: TurnItemId,
  subagents: Schema.optional(
    Schema.Array(Schema.Struct({ threadId: ThreadId, title: label }).pipe(strictStruct)).check(
      Schema.isMaxLength(20),
    ),
  ),
}).pipe(strictStruct);
export type ResponseContextRecord = typeof ResponseContextRecord.Type;

export const KnownComposerContextRecord = Schema.Union([
  Native.ImageContextRecord,
  Native.FileContextRecord,
  Native.TerminalContextRecord,
  Native.ElementContextRecord,
  Native.PreviewAnnotationContextRecord,
  Native.ReviewCommentContextRecord,
  Native.MentionContextRecord,
  Native.SkillContextRecord,
  ThreadContextRecord,
  ResponseContextRecord,
]);
export type KnownComposerContextRecord = typeof KnownComposerContextRecord.Type;
export const UnknownContextRecord = Schema.Struct({
  ...Native.UnknownContextRecord.fields,
  kind: ComposerContextKind.check(
    Schema.isPattern(new RegExp(`^(?!(?:${COMPOSER_CONTEXT_KINDS.join("|")})$)`)),
  ),
});
export type UnknownContextRecord = typeof UnknownContextRecord.Type;
export const ComposerContextRecord = Schema.Union([
  ...KnownComposerContextRecord.members,
  UnknownContextRecord,
]);
export type ComposerContextRecord = typeof ComposerContextRecord.Type;
export const OrchestrationMessageContext = Schema.Struct({
  version: Schema.Literal(1),
  // Server-owned attribution is credential provenance, not an environment target.
  guest: Schema.optional(Native.GuestMessageAttribution.pipe(strictStruct)),
  records: Schema.Array(Schema.Unknown)
    .check(
      Schema.isMaxLength(Native.COMPOSER_CONTEXT_MAX_RECORDS),
      Schema.makeFilter((records) => {
        try {
          return JSON.stringify(records).length <= 16_000_000;
        } catch {
          return false;
        }
      }),
    )
    .pipe(Schema.decodeTo(ForwardCompatibleArray(ComposerContextRecord)))
    .check(
      Schema.makeFilter(
        (records) => new Set(records.map((record) => record.contextId)).size === records.length,
      ),
    ),
});
export type OrchestrationMessageContext = typeof OrchestrationMessageContext.Type;

export const COMPOSER_CONTEXT_CLIPBOARD_MIME = "application/x-paperkite-composer-context+json";
export const ComposerContextClipboardFragment = Schema.Struct({
  version: Schema.Literal(2),
  source: Schema.optional(
    Schema.Struct({
      threadId: Schema.optional(ThreadId),
      messageId: Schema.optional(MessageId),
    }).pipe(strictStruct),
  ),
  records: Schema.Array(ComposerContextRecord).check(
    Schema.isMaxLength(Native.COMPOSER_CONTEXT_MAX_RECORDS),
  ),
}).pipe(strictStruct);
export type ComposerContextClipboardFragment = typeof ComposerContextClipboardFragment.Type;
export {
  ComposerContextId,
  ComposerContextReferenceId,
  COMPOSER_CONTEXT_MAX_RECORDS,
  COMPOSER_CONTEXT_LABEL_MAX_CHARS,
  COMPOSER_CONTEXT_TERMINAL_TEXT_MAX_CHARS,
  COMPOSER_CONTEXT_REVIEW_TEXT_MAX_CHARS,
  COMPOSER_CONTEXT_REVIEW_DIFF_MAX_CHARS,
  COMPOSER_CONTEXT_PREVIEW_COMMENT_MAX_CHARS,
  ImageContextRecord,
  FileContextRecord,
  TerminalContextRecord,
  ElementContextRecord,
  ElementContextDetails,
  ElementContextSource,
  PreviewAnnotationContextRecord,
  ReviewCommentContextRecord,
  MentionContextRecord,
  SkillContextRecord,
} from "../composerContext.ts";
export {
  ASSISTANT_CITATION_CONTEXT_LENGTH,
  ASSISTANT_CITATION_MAX_COMMENT_LENGTH,
  ASSISTANT_CITATION_MAX_ID_LENGTH,
  ASSISTANT_CITATION_MAX_TEXT_LENGTH,
} from "../assistantCitations.ts";
