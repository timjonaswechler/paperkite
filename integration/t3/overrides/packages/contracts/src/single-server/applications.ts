import * as Schema from "effect/Schema";

const title = Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(160));
export const ApplicationInput = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/)),
  revision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  company: title,
  position: title,
  status: Schema.Literals([
    "draft",
    "saved",
    "sent",
    "interview",
    "offer",
    "rejected",
    "withdrawn",
  ]),
  deadline: Schema.String.check(Schema.isPattern(/^(?:\d{4}-\d{2}-\d{2})?$/)),
  contact: Schema.String.check(Schema.isMaxLength(300)),
  posting: Schema.String.check(Schema.isMaxLength(24000)),
  notes: Schema.String.check(Schema.isMaxLength(12000)),
});
export type ApplicationInput = typeof ApplicationInput.Type;
const templateId = Schema.NullOr(ApplicationInput.fields.id);
export const ApplicationSave = Schema.Struct({
  analysisVersion: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  ...ApplicationInput.fields,
  templates: Schema.optionalKey(Schema.Struct({ cv: templateId, cover: templateId })),
});
export type ApplicationSave = typeof ApplicationSave.Type;
export const Application = Schema.Struct({
  ...ApplicationInput.fields,
  workspaceRoot: Schema.String,
});
export type Application = typeof Application.Type;
export const ApplicationSaveIssue = Schema.Literals(["conflict", "analysis", "templates"]);
export type ApplicationSaveIssue = typeof ApplicationSaveIssue.Type;
export const ApplicationSaveResult = Schema.Union([Application, ApplicationSaveIssue]);
const applicationPrefix = "application-";
export const applicationProject = (id: string) => applicationPrefix + id;
export const isApplicationProject = (id: string) => id.startsWith(applicationPrefix);

export const PostingRequest = Schema.Struct({
  url: Schema.String.check(Schema.isMaxLength(4096)),
});
export const PostingFields = Schema.Struct({
  company: Schema.String.check(Schema.isMaxLength(160)),
  position: Schema.String.check(Schema.isMaxLength(160)),
  contact: Schema.String.check(Schema.isMaxLength(300)),
  deadline: ApplicationInput.fields.deadline,
  posting: Schema.String.check(Schema.isMaxLength(24000)),
});
export type PostingFields = typeof PostingFields.Type;
export const PostingResult = Schema.Union([
  PostingFields,
  Schema.Literals(["unavailable", "failed"]),
]);

// A preparation is not an application. Only explicitly edited keys override suggestions,
// including an intentional empty string. The worker never writes to the draft.
const id = ApplicationInput.fields.id;
const version = Schema.Int.check(Schema.isGreaterThan(0));
const draft = Schema.Struct({
  deadline: Schema.optionalKey(PostingFields.fields.deadline),
  contact: Schema.optionalKey(PostingFields.fields.contact),
  notes: Schema.optionalKey(ApplicationInput.fields.notes),
  status: Schema.optionalKey(ApplicationInput.fields.status),
  company: Schema.optionalKey(PostingFields.fields.company),
  position: Schema.optionalKey(PostingFields.fields.position),
  posting: Schema.optionalKey(PostingFields.fields.posting),
});
export type PostingDraft = typeof draft.Type;
export const PostingSummary = Schema.Struct({
  id,
  version,
  host: Schema.String,
  company: PostingFields.fields.company,
  position: PostingFields.fields.position,
  state: Schema.Literals([
    "queued",
    "running",
    "input",
    "failed",
    "timeout",
    "interrupted",
    "cancelled",
    "review",
  ]),
  startedAt: Schema.NullOr(Schema.String),
});
export type PostingSummary = typeof PostingSummary.Type;
export function isAnalyzing(job: PostingSummary) {
  return job.state === "queued" || job.state === "running";
}
export const PostingAnalysis = Schema.Struct({
  ...PostingSummary.fields,
  url: PostingRequest.fields.url,
  draft,
  proposal: Schema.NullOr(PostingFields),
});
export type PostingAnalysis = typeof PostingAnalysis.Type;
export const AnalysisCommand = Schema.Union([
  Schema.Struct({ action: Schema.Literal("start"), id, url: PostingRequest.fields.url, draft }),
  Schema.Struct({ action: Schema.Literal("read"), id }),
  Schema.Struct({ action: Schema.Literals(["cancel", "discard"]), id, version }),
  Schema.Struct({ action: Schema.Literals(["save", "retry", "analyzeText"]), id, version, draft }),
]);
export type AnalysisCommand = typeof AnalysisCommand.Type;
export const AnalysisResult = Schema.Union([
  PostingAnalysis,
  Schema.Literals(["discarded", "duplicate", "invalid", "stale"]),
]);
export type AnalysisResult = typeof AnalysisResult.Type;
