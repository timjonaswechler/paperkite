import * as Schema from "effect/Schema";
import { pageNumbers } from "./attachments.ts";

const id = Schema.String.check(Schema.isPattern(/^[a-f0-9-]{36}$/));
const key = Schema.Union([id, Schema.Literals(["cover", "cv"])]);
const version = Schema.String.check(Schema.isMaxLength(570));
const pages = Schema.String.check(Schema.isMaxLength(500));
const source = Schema.Struct({
  key,
  version,
  name: Schema.String,
  format: Schema.Literals(["pdf", "png", "jpeg"]),
  pageCount: Schema.NullOr(Schema.Int),
  pages,
  size: Schema.NullOr(Schema.Int),
});
export type PackageSource = typeof source.Type;
const part = Schema.Struct({ key, version, pages });
export type PackagePart = typeof part.Type;
const limit = Schema.NullOr(Schema.Int.check(Schema.isGreaterThan(0)));
export const maxOutputs = 52;
export const maxParts = 150;
const output = Schema.Struct({
  name: Schema.String.check(Schema.isMaxLength(120)),
  maxBytes: limit,
  parts: Schema.Array(part).check(Schema.isMaxLength(maxParts)),
});
export type PackageOutput = typeof output.Type;
export const PackagePlan = Schema.Struct({
  outputs: Schema.Array(output).check(Schema.isMaxLength(maxOutputs)),
  maxBytes: limit,
  compact: Schema.Boolean,
});
export type PackagePlan = typeof PackagePlan.Type;
const measurement = Schema.Struct({
  bytes: Schema.Int,
  initial: Schema.Int,
  count: Schema.Int,
  dpi: Schema.Int,
});
export type Measurement = typeof measurement.Type;
export const PackageRecord = Schema.Struct({
  id,
  created: Schema.Int,
  plan: PackagePlan,
  sources: Schema.Array(source),
  files: Schema.Array(measurement),
});
export type PackageRecord = typeof PackageRecord.Type;
const applicationId = id;
export const PackageRequest = Schema.Union([
  Schema.Struct({ action: Schema.Literal("list"), applicationId, before: Schema.NullOr(id) }),
  Schema.Struct({ action: Schema.Literal("build"), applicationId, id, plan: PackagePlan }),
  Schema.Struct({
    action: Schema.Literal("read"),
    applicationId,
    id,
    index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }),
]);
export type PackageRequest = typeof PackageRequest.Type;
export const PackageResult = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("state"),
    sources: Schema.Array(source),
    history: Schema.Array(PackageRecord),
    more: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("created"), record: PackageRecord }),
  Schema.Struct({ type: Schema.Literal("pdf"), data: Schema.String }),
  Schema.Struct({ type: Schema.Literal("oversize"), files: Schema.Array(measurement) }),
  Schema.Struct({
    type: Schema.Literal("error"),
    reason: Schema.Literals(["empty", "name", "pages", "conflict", "limit", "renderer", "storage"]),
  }),
]);
export type PackageResult = typeof PackageResult.Type;

export function pdfName(name: string) {
  return (
    name
      .trim()
      .replace(/\.pdf$/i, "")
      .trim() + ".pdf"
  );
}

export function validatePlan(
  plan: PackagePlan,
  sources: readonly PackageSource[],
): "empty" | "limit" | "name" | "pages" | "conflict" | null {
  if (!plan.outputs.length || plan.outputs.some((o) => !o.parts.length)) return "empty";
  if (
    plan.outputs.length > maxOutputs ||
    plan.outputs.reduce((sum, o) => sum + o.parts.length, 0) > maxParts
  )
    return "limit";
  const names = new Set<string>();
  const byKey = new Map(sources.map((s) => [s.key, s]));
  for (const file of plan.outputs) {
    const name = pdfName(file.name).normalize("NFC").toLowerCase();
    if (
      !/^[^./\\:*?"<>|\u0000-\u001f\u007f]+[^/\\:*?"<>|\u0000-\u001f\u007f]*\.pdf$/.test(name) ||
      file.name.length > 120 ||
      names.has(name)
    )
      return "name";
    names.add(name);
    for (const p of file.parts) {
      const current = byKey.get(p.key);
      if (!current || current.version !== p.version) return "conflict";
      if (
        (current.format !== "pdf" && p.pages.trim()) ||
        !pageNumbers(p.pages, current.pageCount ?? 100)
      )
        return "pages";
    }
  }
  return null;
}

export function exceedsLimits(plan: PackagePlan, files: readonly Measurement[]) {
  return (
    files.some((f, i) => f.bytes > (plan.outputs[i]?.maxBytes ?? Infinity)) ||
    files.reduce((total, f) => total + f.bytes, 0) > (plan.maxBytes ?? Infinity)
  );
}
