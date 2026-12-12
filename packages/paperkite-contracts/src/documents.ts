import * as Schema from "effect/Schema";

const text = (max: number) =>
  Schema.String.check(
    Schema.isMaxLength(max),
    Schema.isPattern(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f]*$/),
  );
const label = text(120).check(Schema.isPattern(/\S/));
const revision = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const id = Schema.String.check(Schema.isPattern(/^[a-f0-9-]{36}$/));
const kind = Schema.Literals(["cv", "cover"]);
export type DocumentKind = typeof kind.Type;

export const sources = [
  "name",
  "firstName",
  "lastName",
  "email",
  "phone",
  "address",
  "summary",
  "experience",
  "education",
  "skills",
  "company",
  "position",
  "contact",
  "text",
] as const;
export type FieldSource = (typeof sources)[number];
export const Mapping = Schema.Struct({
  index: revision,
  match: text(8000).check(Schema.isPattern(/\S/)),
  label,
  source: Schema.Literals(sources),
});
export type Mapping = typeof Mapping.Type;
export const Mappings = Schema.Array(Mapping).check(Schema.isMaxLength(160));
export const Field = Schema.Struct({
  key: text(130),
  label,
  hidden: Schema.optionalKey(Schema.Array(revision).check(Schema.isMaxLength(60))),
  entries: Schema.Array(text(8000)).check(Schema.isMaxLength(60)),
});
export type Field = typeof Field.Type;
export const Fields = Schema.Array(Field).check(Schema.isMaxLength(160));
const original = Schema.Struct({
  format: Schema.Literals(["docx", "odt", "tex", "zip"]),
  data: Schema.String.check(Schema.isMaxLength(6990508)),
});
export type Original = typeof original.Type;
const template = Schema.Struct({ id, name: label, kind, format: original.fields.format });
export type Template = typeof template.Type;
const target = { applicationId: id, kind };
const snapshot = Schema.Struct({ templateId: id, revision, fields: Fields });
export type Snapshot = typeof snapshot.Type;
const profile = Schema.Struct({ revision, fields: Fields });
export const Library = Schema.Struct({
  profile,
  templates: Schema.Array(template),
  document: Schema.NullOr(snapshot),
});
export type Library = typeof Library.Type;

export const DocumentRequest = Schema.Union([
  Schema.Struct({ action: Schema.Literal("library"), kind, applicationId: Schema.NullOr(id) }),
  Schema.Struct({ action: Schema.Literal("inspect"), original }),
  Schema.Struct({
    action: Schema.Literal("analyze"),
    segments: Schema.Array(text(8000)).check(Schema.isMaxLength(500)),
    kind,
  }),
  Schema.Struct({
    action: Schema.Literal("import"),
    original,
    template,
    mappings: Mappings,
    profile,
  }),
  Schema.Struct({ action: Schema.Literal("profile"), profile }),
  Schema.Struct({ action: Schema.Literal("save"), ...target, document: snapshot }),
  Schema.Struct({ action: Schema.Literal("preview"), templateId: id, fields: Fields }),
  Schema.Struct({ action: Schema.Literal("pdf"), ...target, revision }),
  Schema.Struct({ action: Schema.Literal("tailor"), ...target, fields: Fields }),
  Schema.Struct({ action: Schema.Literal("open"), ...target, templateId: id }),
]);
export type DocumentRequest = typeof DocumentRequest.Type;
export const DocumentResult = Schema.Union([
  Schema.Struct({ type: Schema.Literal("library"), library: Library }),
  Schema.Struct({
    type: Schema.Literal("inspection"),
    segments: Schema.Array(Schema.String),
    mappings: Mappings,
    pdf: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({ type: Schema.Literal("analysis"), mappings: Mappings }),
  Schema.Struct({ type: Schema.Literal("fields"), fields: Fields }),
  Schema.Struct({ type: Schema.Literal("pdf"), data: Schema.String }),
  Schema.Struct({ type: Schema.Literal("saved") }),
  Schema.Struct({
    type: Schema.Literal("error"),
    reason: Schema.Literals(["invalid", "conflict", "renderer", "agent", "storage"]),
  }),
]);
export type DocumentResult = typeof DocumentResult.Type;
