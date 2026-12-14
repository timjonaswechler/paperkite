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
  ...ApplicationInput.fields,
  templates: Schema.optionalKey(Schema.Struct({ cv: templateId, cover: templateId })),
});
export type ApplicationSave = typeof ApplicationSave.Type;
export const Application = Schema.Struct({
  ...ApplicationInput.fields,
  workspaceRoot: Schema.String,
});
export type Application = typeof Application.Type;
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
