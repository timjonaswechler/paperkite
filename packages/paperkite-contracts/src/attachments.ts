import * as Schema from "effect/Schema";

export const maxFileBytes = 10 * 1024 * 1024;
export const maxFilePages = 100;
export const maxSelection = 50;
const id = Schema.String.check(Schema.isPattern(/^[a-f0-9-]{36}$/));
const revision = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const AttachmentName = Schema.String.check(
  Schema.isMaxLength(240),
  Schema.isPattern(/^[^/\\\u0000-\u001f\u007f]+\.(?:pdf|png|jpe?g)$/i),
);
export const categories = ["employment", "education", "certificate", "other"] as const;
const category = Schema.Literals(categories);
export type AttachmentCategory = typeof category.Type;
const range = Schema.String.check(Schema.isMaxLength(500));
const file = Schema.Struct({
  id,
  name: AttachmentName,
  format: Schema.Literals(["pdf", "png", "jpeg"]),
  size: Schema.Int,
  pageCount: Schema.Int,
  applicationId: Schema.NullOr(id),
});
export type Attachment = typeof file.Type;
const libraryFile = Schema.Struct({
  ...file.fields,
  category,
  metadataRevision: revision,
  usageCount: revision,
});
export type LibraryAttachment = typeof libraryFile.Type;
const selected = Schema.Struct({ ...file.fields, pages: range });
export type SelectedAttachment = typeof selected.Type;
const state = Schema.Struct({
  type: Schema.Literal("state"),
  revision,
  library: Schema.Array(libraryFile),
  selection: Schema.Array(selected),
});
export type AttachmentState = typeof state.Type;
const target = { id, applicationId: id, revision };
export const AttachmentRequest = Schema.Union([
  Schema.Struct({ action: Schema.Literal("list"), applicationId: Schema.NullOr(id) }),
  Schema.Struct({
    action: Schema.Literal("upload"),
    id,
    applicationId: Schema.NullOr(id),
    revision,
    name: AttachmentName,
    category: Schema.optional(category),
    data: Schema.String.check(Schema.isMaxLength(4 * Math.ceil(maxFileBytes / 3))),
  }),
  Schema.Struct({ action: Schema.Literal("edit"), id, revision, name: AttachmentName, category }),
  Schema.Struct({ action: Schema.Literal("delete"), id, revision: Schema.optional(revision) }),
  Schema.Struct({ action: Schema.Literals(["add", "remove", "up", "down"]), ...target }),
  Schema.Struct({ action: Schema.Literal("pages"), ...target, pages: range }),
  Schema.Struct({
    action: Schema.Literal("read"),
    id,
    applicationId: Schema.NullOr(id),
    pages: range,
  }),
]);
export type AttachmentRequest = typeof AttachmentRequest.Type;
export const AttachmentResult = Schema.Union([
  state,
  Schema.Struct({ type: Schema.Literal("file"), data: Schema.String }),
  Schema.Struct({ type: Schema.Literal("saved") }),
  Schema.Struct({
    type: Schema.Literal("error"),
    reason: Schema.Literals([
      "invalid",
      "limit",
      "duplicate",
      "inUse",
      "conflict",
      "renderer",
      "pages",
      "storage",
      "full",
    ]),
  }),
]);
export type AttachmentResult = typeof AttachmentResult.Type;

// A blank selection means the whole original. Keep explicit page order and reject overlaps.
export function pageNumbers(range: string, pageCount: number): number[] | null {
  if (
    !Number.isInteger(pageCount) ||
    pageCount < 1 ||
    pageCount > maxFilePages ||
    range.length > 500
  )
    return null;
  if (!range.trim()) return Array.from({ length: pageCount }, (_, i) => i + 1);
  const selected = new Set<number>();
  for (const token of range.split(",")) {
    const parts = /^\s*([1-9]\d{0,2})(?:\s*[-–]\s*([1-9]\d{0,2}))?\s*$/.exec(token);
    if (!parts) return null;
    const start = Number(parts[1]),
      end = Number(parts[2] ?? parts[1]);
    if (end < start || end > pageCount) return null;
    for (let i = start; i <= end; i++) {
      if (selected.has(i)) return null;
      selected.add(i);
    }
  }
  return [...selected];
}
