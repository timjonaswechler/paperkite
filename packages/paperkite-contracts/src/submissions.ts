import * as Schema from "effect/Schema";
import { PackageRecord } from "./packages.ts";

const id = Schema.String.check(Schema.isPattern(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/));
const position = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const maxSubmissionFiles = 150;
const pdf = Schema.Struct({
  packageId: id,
  index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
const SubmissionDocuments = Schema.Union([
  Schema.Struct({
    mode: Schema.Literal("pdfs"),
    files: Schema.Array(pdf).check(Schema.isMinLength(1), Schema.isMaxLength(maxSubmissionFiles)),
  }),
  Schema.Struct({ mode: Schema.Literals(["none", "later"]) }),
]);
export const SubmissionDetails = Schema.Struct({
  date: Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/)),
  channel: Schema.Literals(["portal", "email", "post", "personal", "other"]),
  documents: SubmissionDocuments,
});
export type SubmissionDetails = typeof SubmissionDetails.Type;
export const SubmissionRecord = Schema.Struct({
  id,
  position,
  revision: Schema.Int.check(Schema.isGreaterThan(0)),
  ...SubmissionDetails.fields,
});
export type SubmissionRecord = typeof SubmissionRecord.Type;
export const SubmissionRequest = Schema.Union([
  Schema.Struct({ action: Schema.Literal("list"), applicationId: id }),
  Schema.Struct({
    action: Schema.Literal("save"),
    applicationId: id,
    id,
    position,
    // Validate the user's calendar day even when the server is in another time zone.
    utcOffsetMinutes: Schema.Int.check(Schema.isBetween({ minimum: -720, maximum: 840 })),
    revision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    ...SubmissionDetails.fields,
  }),
]);
export type SubmissionRequest = typeof SubmissionRequest.Type;
export const SubmissionResult = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("state"),
    entries: Schema.Array(SubmissionRecord),
    packages: Schema.Array(PackageRecord),
  }),
  Schema.Struct({ type: Schema.Literal("saved"), record: SubmissionRecord }),
  Schema.Struct({
    type: Schema.Literal("error"),
    reason: Schema.Literals(["date", "order", "references", "conflict", "storage"]),
  }),
]);
export type SubmissionResult = typeof SubmissionResult.Type;

export function validSubmissionDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day || month > 12) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
}
