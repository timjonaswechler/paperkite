import {
  maxOutputs,
  pdfName,
  type PackagePart,
  type PackagePlan,
  type PackageSource,
} from "@paperkite/contracts/packages";
import type { useGT } from "gt-react";
import { randomUUID } from "../../lib/utils";

export type DraftFile = { uid: string; name: string; limit: string; parts: readonly PackagePart[] };
export type Draft = { files: readonly DraftFile[]; limit: string; compact: boolean };
export const asPart = ({ key, version, pages }: PackageSource): PackagePart => ({
  key,
  version,
  pages,
});
export function sourceTitle(source: PackageSource, gt: ReturnType<typeof useGT>) {
  return source.key === "cover" ? gt("Cover letter") : source.key === "cv" ? gt("CV") : source.name;
}
// A document can occur more than once, for example on either side of a scan.
export function partKeys(parts: readonly PackagePart[]) {
  const occurrences = new Map<string, number>();
  return parts.map((part) => {
    const n = (occurrences.get(part.key) ?? 0) + 1;
    occurrences.set(part.key, n);
    return part.key + "-" + n;
  });
}
export function sizeLabel(bytes: number) {
  if (bytes < 100000)
    return (bytes / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 }) + " kB";
  return (
    (bytes / 1_000_000).toLocaleString(undefined, {
      maximumFractionDigits: 3,
    }) + " MB"
  );
}
export function asBytes(limit: string) {
  const value = limit.trim().replace(",", ".");
  if (!value) return null;
  const n = Math.round(Number(value) * 1_000_000);
  return /^(?:\d+\.?\d*|\.\d+)$/.test(value) && Number.isSafeInteger(n) && n > 0 ? n : NaN;
}
export function toPlan(draft: Draft): PackagePlan {
  return {
    maxBytes: asBytes(draft.limit),
    compact: draft.compact,
    outputs: draft.files.map((f) => ({
      name: f.name.trim(),
      maxBytes: asBytes(f.limit),
      parts: f.parts,
    })),
  };
}
export function toDraft(plan: PackagePlan): Draft {
  const mb = (bytes: number | null) => (bytes === null ? "" : String(bytes / 1_000_000));
  return {
    limit: mb(plan.maxBytes),
    compact: plan.compact,
    files: plan.outputs.map((o) => ({
      uid: randomUUID(),
      name: o.name,
      parts: o.parts,
      limit: mb(o.maxBytes),
    })),
  };
}
export function unusedName(name: string, files: readonly DraftFile[]) {
  const base =
    name
      .replace(/\.[^.]+$/, "")
      .replaceAll(/[/\\:*?"<>|]/g, "_")
      .replace(/^\.+/, "")
      .trim()
      .slice(0, 110) || "PDF";
  const used = new Set(files.map((f) => pdfName(f.name).normalize("NFC").toLowerCase()));
  for (let i = 1; i <= maxOutputs + 1; i++) {
    const candidate = i === 1 ? base : base + " " + i;
    if (!used.has(pdfName(candidate).normalize("NFC").toLowerCase())) return candidate;
  }
  return base;
}
export type Preset = "one" | "group" | "separate" | "custom";
export function preset(
  mode: Preset,
  sources: readonly PackageSource[],
  gt: ReturnType<typeof useGT>,
): Draft {
  const files: DraftFile[] = [];
  const add = (name: string, selection: readonly PackageSource[]) => {
    files.push({
      uid: randomUUID(),
      name: unusedName(name, files),
      limit: "",
      parts: selection.map(asPart),
    });
  };
  if (mode === "one" || mode === "custom") add(gt("Application"), mode === "one" ? sources : []);
  else {
    const attachments: PackageSource[] = [];
    for (const s of sources) {
      if (mode === "group" && s.key !== "cv" && s.key !== "cover") attachments.push(s);
      else add(sourceTitle(s, gt), [s]);
    }
    if (attachments.length) add(gt("Application attachments"), attachments);
  }
  return { files, limit: "", compact: false };
}
