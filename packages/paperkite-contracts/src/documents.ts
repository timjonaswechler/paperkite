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

export const addressParts = [
  "street",
  "houseNumber",
  "addressExtra",
  "postalCode",
  "city",
  "country",
] as const;
export type AddressPart = (typeof addressParts)[number];
const signature = Schema.optionalKey(Schema.String.check(Schema.isMaxLength(349528)));

export const sources = [
  "name",
  "firstName",
  "lastName",
  "email",
  "phone",
  "address",
  ...addressParts,
  "signature",
  "summary",
  "experience",
  "education",
  "skills",
  "company",
  "position",
  "contact",
  "recipientAddress",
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
  signature,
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
const template = Schema.Struct({
  id,
  name: label,
  kind,
  format: original.fields.format,
  version: Schema.Int.check(Schema.isGreaterThan(0)),
  baseId: Schema.NullOr(id),
});
export type Template = typeof template.Type;
const target = { applicationId: id, kind };
const snapshot = Schema.Struct({ templateId: id, revision, fields: Fields });
export type Snapshot = typeof snapshot.Type;
// Only the shared profile can contain background notes. Rendering and saved
// application snapshots deliberately keep the plain string Field contract.
const profileEntry = Schema.Struct({ id, text: text(8000), note: text(8000) });
export type ProfileEntry = typeof profileEntry.Type;
const profileField = Schema.Struct({
  signature,
  structured: Schema.optionalKey(Schema.Boolean),
  key: Field.fields.key,
  label,
  hidden: Field.fields.hidden,
  entries: Schema.Array(Schema.Union([text(8000), profileEntry])).check(Schema.isMaxLength(60)),
});
export type ProfileField = typeof profileField.Type;
export const ProfileFields = Schema.Array(profileField).check(Schema.isMaxLength(160));
const profile = Schema.Struct({ revision, fields: ProfileFields });
const path = text(240);
const texEngine = Schema.Literals(["pdflatex", "xelatex"]);
const texBundle = Schema.Literals(["cm-super", "cmbright", "fontawesome5", "libertine"]);
export type TexBundle = typeof texBundle.Type;
export const DocumentBuild = Schema.Struct({
  engine: Schema.Literals(["writer", "pdflatex", "xelatex", "script"]),
  packages: Schema.Array(texBundle).check(Schema.isMaxLength(4)),
  release: Schema.Literal("2025"),
  version: Schema.optionalKey(text(256)),
});
export type DocumentBuild = typeof DocumentBuild.Type;
export const texBundles = {
  "cm-super": {
    name: "cm-super",
    size: "64.6 MB",
    matches: /^(?:[et]c[a-z]+|tcrm|tcss)\d{4}$|^cm-super(?:-\w+)?\.map$/i,
  },
  cmbright: { name: "cmbright + hfbright", size: "945 KB", matches: /^cmbright\.sty$/i },
  fontawesome5: { name: "fontawesome5", size: "867 KB", matches: /^fontawesome5\.sty$/i },
  libertine: {
    name: "libertine + mweights",
    size: "13.9 MB",
    matches: /^(?:libertine|mweights)\.sty$/i,
  },
} satisfies Record<TexBundle, { name: string; size: string; matches: RegExp }>;
const templateDetails = Schema.Struct({
  type: Schema.Literal("template"),
  template,
  main: Schema.NullOr(path),
  build: Schema.optionalKey(DocumentBuild),
  mappings: Mappings,
  fields: Fields,
  proof: Schema.NullOr(Schema.String),
  sourceChanged: Schema.Boolean,
});
export type TemplateDetails = typeof templateDetails.Type;
const ticket = { id, revision };
export const ImportDraft = Schema.Struct({
  signature,
  name: text(120),
  mappings: Schema.Array(
    Schema.Struct({
      index: revision,
      match: text(8000),
      label: text(120),
      source: Mapping.fields.source,
    }),
  ).check(Schema.isMaxLength(160)),
  reviewing: Schema.Boolean,
  profile: Schema.NullOr(profile),
});
export type ImportDraft = typeof ImportDraft.Type;
const summary = {
  bytes: Schema.optionalKey(revision),
  changedAt: Schema.optionalKey(revision),
};
const importSummary = Schema.Struct({
  ...ticket,
  name: Schema.String,
  format: original.fields.format,
  ...summary,
});
export const coverInstructionsLimit = 4000;
export const AnalysisSettings = Schema.Struct({
  instructions: Schema.optionalKey(text(coverInstructionsLimit)),
  revision,
  enabled: Schema.Boolean,
  selection: Schema.NullOr(
    Schema.Struct({
      instanceId: text(256).check(Schema.isPattern(/\S/)),
      model: text(256).check(Schema.isPattern(/\S/)),
      options: Schema.optionalKey(
        Schema.Array(
          Schema.Struct({ id: text(128), value: Schema.Union([text(512), Schema.Boolean]) }),
        ).check(Schema.isMaxLength(32)),
      ),
    }),
  ),
});
export type AnalysisSettings = typeof AnalysisSettings.Type;
export type ImportSummary = typeof importSummary.Type;
const importSession = Schema.Struct({
  type: Schema.Literal("session"),
  analysis: Schema.optionalKey(AnalysisSettings),
  ...ticket,
  baseId: Schema.NullOr(id),
  draft: ImportDraft,
  baseHasSignature: Schema.optionalKey(Schema.Boolean),
  format: original.fields.format,
  main: Schema.NullOr(path),
  build: Schema.optionalKey(DocumentBuild),
  script: Schema.optionalKey(text(16384)),
  roots: Schema.Array(path),
  files: Schema.Array(path),
  missing: Schema.Array(text(480)),
  segments: Schema.Array(Schema.String),
  unavailableFonts: Schema.NullOr(Schema.Array(label)),
  profile,
  proof: Schema.NullOr(Schema.String),
});
export type ImportSession = typeof importSession.Type;
export const Library = Schema.Struct({
  profile,
  templates: Schema.Array(template),
  document: Schema.NullOr(snapshot),
  initialDraft: Schema.optionalKey(snapshot),
});
export type Library = typeof Library.Type;

const contextSources = Schema.Struct({
  job: revision,
  posting: Schema.Boolean,
  profile: revision,
  cv: revision,
  cover: revision,
});
export const ContextReceipt = Schema.Struct({ sources: contextSources, sentAt: revision });
const chatTarget = {
  applicationId: id,
  threadId: text(256).check(Schema.isPattern(/\S/)),
};
const replacement = {
  key: text(130),
  index: revision.check(Schema.isLessThan(60)),
  text: text(8000).check(Schema.isPattern(/\S/)),
};
export const DocumentReplacements = Schema.Array(Schema.Struct(replacement)).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(60),
);
const proposal = Schema.Struct({
  id,
  templateId: id,
  revision,
  changes: Schema.Array(Schema.Struct({ ...replacement, label, original: text(8000) })),
});
export type DocumentProposal = typeof proposal.Type;
const review = Schema.Struct({
  kind,
  shared: Schema.Boolean,
  proposal: Schema.NullOr(proposal),
});
export type DocumentReview = typeof review.Type;
export const DocumentRequest = Schema.Union([
  Schema.Struct({ action: Schema.Literal("shareDraft"), ...chatTarget, kind, document: snapshot }),
  Schema.Struct({ action: Schema.Literal("withdrawDraft"), ...chatTarget, kind }),
  Schema.Struct({
    action: Schema.Literal("reviewProposal"),
    ...chatTarget,
    kind,
    id,
    accept: Schema.Boolean,
  }),
  Schema.Struct({
    action: Schema.Literal("chatContext"),
    ...chatTarget,
    mode: Schema.Literals(["read", "off", "next", "cancel"]),
  }),
  Schema.Struct({ action: Schema.Literal("library"), kind, applicationId: Schema.NullOr(id) }),
  Schema.Struct({ action: Schema.Literal("inspect"), original }),
  Schema.Struct({
    action: Schema.Literal("analyze"),
    settingsRevision: revision,
    segments: Schema.Array(text(8000)).check(Schema.isMaxLength(500)),
    kind,
  }),
  Schema.Struct({ action: Schema.Literal("imports"), kind }),
  Schema.Struct({
    action: Schema.Literal("selectTemplate"),
    kind,
    id: Schema.NullOr(id),
    previous: Schema.NullOr(id),
  }),
  Schema.Struct({ action: Schema.Literal("renameTemplate"), id, previous: label, name: label }),
  Schema.Struct({ action: Schema.Literal("deleteTemplate"), id, previous: label }),
  Schema.Struct({
    action: Schema.Literal("analysisSettings"),
    purpose: Schema.optionalKey(Schema.Literal("cover")),
  }),
  Schema.Struct({
    action: Schema.Literal("saveAnalysisSettings"),
    purpose: Schema.optionalKey(Schema.Literal("cover")),
    settings: AnalysisSettings,
  }),
  Schema.Struct({ action: Schema.Literal("template"), id }),
  Schema.Struct({ action: Schema.Literal("original"), id }),
  Schema.Struct({ action: Schema.Literal("reviseTemplate"), id, baseId: id }),
  Schema.Struct({ action: Schema.Literal("beginImport"), id, kind, name: label, original }),
  Schema.Struct({ action: Schema.Literal("resumeImport"), id }),
  Schema.Struct({ action: Schema.Literal("setEngine"), ...ticket, engine: texEngine }),
  Schema.Struct({
    action: Schema.Literal("enableScript"),
    ...ticket,
    confirmed: Schema.Literal(true),
  }),
  Schema.Struct({
    action: Schema.Literal("installTex"),
    ...ticket,
    packages: Schema.Array(texBundle).check(Schema.isMinLength(1), Schema.isMaxLength(4)),
    confirmed: Schema.Literal(true),
  }),
  Schema.Struct({ action: Schema.Literal("selectRoot"), ...ticket, main: path }),
  Schema.Struct({ action: Schema.Literal("replaceImport"), ...ticket, original }),
  Schema.Struct({ action: Schema.Literal("editImport"), ...ticket, draft: ImportDraft }),
  Schema.Struct({ action: Schema.Literal("previewImport"), ...ticket }),
  Schema.Struct({ action: Schema.Literal("checkImport"), ...ticket }),
  Schema.Struct({ action: Schema.Literal("discardImport"), ...ticket }),
  Schema.Struct({
    action: Schema.Literal("approveImport"),
    ...ticket,
    comparedWith: Schema.optionalKey(id),
  }),
  Schema.Struct({ action: Schema.Literal("profile"), profile }),
  Schema.Struct({ action: Schema.Literal("save"), ...target, document: snapshot }),
  Schema.Struct({ action: Schema.Literal("preview"), templateId: id, fields: Fields }),
  Schema.Struct({ action: Schema.Literal("pdf"), ...target, revision }),
  Schema.Struct({ action: Schema.Literal("open"), ...target, templateId: id }),
]);
export type DocumentRequest = typeof DocumentRequest.Type;
export const DocumentResult = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("chatContext"),
    mode: Schema.Literals(["off", "next", "sent", "initial"]),
    current: contextSources,
    receipt: Schema.NullOr(ContextReceipt),
    reviews: Schema.optionalKey(Schema.Array(review)),
  }),
  importSession,
  templateDetails,
  Schema.Struct({ type: Schema.Literal("original"), original }),
  Schema.Struct({
    type: Schema.Literal("imports"),
    items: Schema.Array(importSummary),
    templates: Schema.Array(
      Schema.Struct({ ...template.fields, ...summary, pageCount: Schema.optionalKey(revision) }),
    ),
    selectedId: Schema.optionalKey(Schema.NullOr(id)),
  }),
  Schema.Struct({ type: Schema.Literal("settings"), settings: AnalysisSettings }),
  Schema.Struct({ type: Schema.Literal("approved"), template }),
  Schema.Struct({
    type: Schema.Literal("question"),
    roots: Schema.Array(path),
    missing: Schema.Array(text(480)),
  }),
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
    reason: Schema.Literals([
      "invalid",
      "conflict",
      "renderer",
      "download",
      "buildChanged",
      "agent",
      "storage",
      "inUse",
      "signature",
    ]),
  }),
]);
export type DocumentResult = typeof DocumentResult.Type;

// A letter can be written and reviewed even without a printable layout.
export const LetterStatus = Schema.Struct({
  applicationId: id,
  revision,
  state: Schema.Literals([
    "queued",
    "running",
    "posting",
    "background",
    "incomplete",
    "changed",
    "failed",
    "timeout",
    "interrupted",
    "review",
    "saved",
  ]),
  startedAt: Schema.NullOr(Schema.String),
});
export type LetterStatus = typeof LetterStatus.Type;
export const Letter = Schema.Struct({ ...LetterStatus.fields, body: text(8000) });
export type Letter = typeof Letter.Type;
export const LetterRequest = Schema.Union([
  Schema.Struct({ action: Schema.Literal("read"), applicationId: id }),
  Schema.Struct({ action: Schema.Literal("retry"), applicationId: id, revision }),
  Schema.Struct({
    action: Schema.Literal("save"),
    applicationId: id,
    revision,
    body: text(8000).check(Schema.isPattern(/\S/)),
  }),
]);
export type LetterRequest = typeof LetterRequest.Type;
export const LetterResult = Schema.Union([
  Letter,
  Schema.Literals(["missing", "conflict", "disabled"]),
]);
export type LetterResult = typeof LetterResult.Type;
export function isWriting(letter: LetterStatus) {
  return letter.state === "queued" || letter.state === "running";
}
