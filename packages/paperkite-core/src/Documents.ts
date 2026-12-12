import {
  sources,
  type Field,
  type FieldSource,
  type Mapping,
  type ProfileField,
  type ProfileEntry,
} from "@paperkite/contracts/documents";

export function isList(key: string) {
  return key === "experience" || key === "education" || key === "skills";
}

export function isProfile(key: string) {
  return !key.startsWith("text:") && key !== "company" && key !== "position" && key !== "contact";
}

function fieldKey(mapping: Mapping) {
  return mapping.source === "text" ? "text:" + mapping.label.trim() : mapping.source;
}

export function defaultFields(mappings: readonly Mapping[]) {
  const fields = new Map<string, Field>();
  for (const mapping of mappings) {
    const key = fieldKey(mapping);
    const previous = fields.get(key);
    if (!previous) fields.set(key, { key, label: mapping.label, entries: [mapping.match] });
    else if (isList(key))
      fields.set(key, { ...previous, entries: [...previous.entries, mapping.match] });
  }
  return [...fields.values()];
}

export function entryText(entry: string | ProfileEntry) {
  return typeof entry === "string" ? entry : entry.text;
}

export function validProfile(fields: readonly ProfileField[]) {
  const identities = new Set<string>();
  for (const field of fields) {
    if (field.hidden || !sources.some((source) => source === field.key) || !isProfile(field.key))
      return false;
    for (const entry of field.entries) {
      if (typeof entry === "string") continue;
      if (!isList(field.key) || identities.has(entry.id)) return false;
      identities.add(entry.id);
    }
  }
  return validFields(fields.map((field) => ({ ...field, entries: field.entries.map(entryText) })));
}

// Keep job-specific example text until a real application is opened.
// Only mapped, printable values belong in the check or its archived record.
export function reviewFields(mappings: readonly Mapping[], profile: readonly ProfileField[]) {
  return defaultFields(mappings).map((field) => {
    const stored = profile.find((item) => item.key === field.key);
    return stored ? { ...field, entries: stored.entries.map(entryText) } : field;
  });
}

export function populate(
  fields: readonly Field[],
  profile: readonly ProfileField[],
  application: { company: string; position: string; contact: string },
) {
  return fields.map((field) => {
    const key = field.key;
    if (key === "company" || key === "position" || key === "contact")
      return { ...field, entries: [application[key]] };
    const stored = profile.find((item) => item.key === key);
    return stored && isProfile(key) ? { ...field, entries: stored.entries.map(entryText) } : field;
  });
}

export function checkMappings(segments: readonly string[], mappings: readonly Mapping[]) {
  const occupied = new Map<number, [number, number][]>();
  for (const mapping of mappings) {
    const segment = segments[mapping.index];
    if (!segment || !mapping.label.trim() || !mapping.match.trim()) return false;
    const start = segment.indexOf(mapping.match);
    const end = start + mapping.match.length;
    const spans = occupied.get(mapping.index) ?? [];
    if (
      start < 0 ||
      segment.lastIndexOf(mapping.match) !== start ||
      spans.some(([a, b]) => a < end && b > start)
    )
      return false;
    spans.push([start, end]);
    occupied.set(mapping.index, spans);
  }
  return true;
}

export function validFields(fields: readonly Field[], expected?: readonly Field[]) {
  const keys = new Set(fields.map((f) => f.key));
  return (
    keys.size === fields.length &&
    (!expected || (expected.length === keys.size && expected.every((f) => keys.has(f.key)))) &&
    fields.every(
      (f) =>
        f.entries.length <= 60 &&
        (isList(f.key)
          ? !f.hidden || f.hidden.every((i) => i < f.entries.length)
          : !f.hidden && f.entries.length === 1),
    ) &&
    fields.reduce((size, field) => size + field.entries.join("").length, 0) <= 80000
  );
}

export function visibleEntries(field: Field) {
  return field.hidden?.length
    ? field.entries.filter((_, i) => !field.hidden?.includes(i))
    : field.entries;
}

export type Edit = { start: number; end: number; value: string; rows?: readonly string[] };

export function editsFor(
  segments: readonly string[],
  mappings: readonly Mapping[],
  fields: readonly Field[],
) {
  if (!checkMappings(segments, mappings) || !validFields(fields, defaultFields(mappings)))
    throw new Error("Invalid document binding");
  const edits = new Map<number, Edit[]>();
  const seen = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const m of mappings) counts.set(fieldKey(m), (counts.get(fieldKey(m)) ?? 0) + 1);
  let total = 0;
  for (const mapping of mappings.toSorted((a, b) => a.index - b.index)) {
    const key = fieldKey(mapping);
    const entries = visibleEntries(fields.find((f) => f.key === key)!);
    const row = seen.get(key) ?? 0;
    const last = row + 1 === counts.get(key);
    const listField = isList(key);
    const rows = listField && last ? entries.slice(row) : undefined;
    const value = rows ? rows.join("\n") : (entries[listField ? row : 0] ?? "");
    seen.set(key, row + 1);
    total += value.length;
    if (total > 160000) throw new Error("Expansion limit");
    if (value === mapping.match && (!rows || rows.length <= 1)) continue;
    const start = segments[mapping.index]!.indexOf(mapping.match);
    const list = edits.get(mapping.index) ?? [];
    list.push({
      start,
      end: start + mapping.match.length,
      value,
      ...(rows && rows.length > 1 ? { rows } : {}),
    });
    edits.set(mapping.index, list);
  }
  return edits;
}

export function suggestions(segments: readonly string[]) {
  const hints: Record<string, FieldSource> = {
    name: "name",
    vorname: "firstName",
    nachname: "lastName",
    email: "email",
    telefon: "phone",
    adresse: "address",
    profil: "summary",
    berufserfahrung: "experience",
    ausbildung: "education",
    kenntnisse: "skills",
    unternehmen: "company",
    firma: "company",
    position: "position",
    ansprechpartner: "contact",
    company: "company",
    contact: "contact",
  };
  const mappings: Mapping[] = [];
  const emailCount = segments.filter((segment) => segment.includes("@")).length;
  for (const [index, segment] of segments.entries()) {
    for (const match of segment.matchAll(
      /\{\{([\p{L} _-]{1,60})\}\}|[\w.+-]+@[\w.-]+\.[a-z]{2,}/giu,
    )) {
      if (!match[1] && emailCount !== 1) continue;
      const label = match[1]?.trim() || "E-Mail";
      const key = label.toLowerCase().replaceAll("-", "");
      const source = Object.hasOwn(hints, key) ? hints[key]! : "text";
      const mapping = { index, match: match[0], label, source };
      if (checkMappings(segments, [mapping])) mappings.push(mapping);
      if (mappings.length >= 160) return mappings;
    }
  }
  return mappings;
}
