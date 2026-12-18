import {
  sources,
  addressParts,
  type DocumentProposal,
  type Snapshot,
  type Field,
  type FieldSource,
  type Mapping,
  type ProfileField,
  type ProfileEntry,
} from "@paperkite/contracts/documents";

export function isList(key: string) {
  return key === "experience" || key === "education" || key === "skills";
}

function editableInChat(field: Field) {
  return isList(field.key) || field.key === "summary" || field.key.startsWith("text:");
}

// A draft share contains only visible, editable text. Indices in a proposal count visible entries.
export function chatDocument(document: Snapshot): Snapshot {
  return {
    templateId: document.templateId,
    revision: document.revision,
    fields: document.fields.filter(editableInChat).map((field) => ({
      key: field.key,
      label: field.label,
      entries: visibleEntries(field),
    })),
  };
}

export function withDocumentProposal(document: Snapshot, proposal: DocumentProposal) {
  if (document.revision !== proposal.revision || document.templateId !== proposal.templateId)
    return null;
  let applied = 0;
  const fields = document.fields.map((field) => {
    if (!editableInChat(field)) return field;
    const edits = proposal.changes.filter((change) => change.key === field.key);
    if (!edits.length) return field;
    let visible = 0;
    const entries = field.entries.map((entry, index) => {
      if (field.hidden?.includes(index)) return entry;
      const slot = visible++;
      const edit = edits.find((change) => change.index === slot && change.original === entry);
      if (!edit) return entry;
      applied++;
      return edit.text;
    });
    return { ...field, entries };
  });
  return applied === proposal.changes.length && validFields(fields)
    ? { ...document, fields }
    : null;
}

export function isProfile(key: string) {
  return (
    !key.startsWith("text:") &&
    key !== "company" &&
    key !== "position" &&
    key !== "contact" &&
    key !== "recipientAddress"
  );
}

function fieldKey(mapping: Mapping) {
  return mapping.source === "text" ? "text:" + mapping.label.trim() : mapping.source;
}

export function defaultFields(mappings: readonly Mapping[]) {
  const fields = new Map<string, Field>();
  for (const mapping of mappings) {
    const key = fieldKey(mapping);
    const previous = fields.get(key);
    // Keep the marker in the original and its binding, never as the applicant's name or CV.
    const placeholder = isProfile(key) && /^\{\{[\p{L} _-]{1,60}\}\}$/u.test(mapping.match);
    const entry = key === "signature" || placeholder ? "" : mapping.match;
    if (!previous)
      fields.set(key, {
        key,
        label: mapping.label,
        entries: [entry],
      });
    else if (isList(key)) fields.set(key, { ...previous, entries: [...previous.entries, entry] });
  }
  return [...fields.values()];
}

export function entryText(entry: string | ProfileEntry) {
  return typeof entry === "string" ? entry : entry.text;
}

export function validProfile(fields: readonly ProfileField[]) {
  const identities = new Set<string>();
  for (const field of fields) {
    if (field.structured !== undefined && field.key !== "address") return false;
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

export function structuredAddress(fields: readonly ProfileField[]) {
  const value = (key: string) =>
    entryText(fields.find((f) => f.key === key)?.entries[0] ?? "").trim();
  return [
    [value("street"), value("houseNumber")].filter(Boolean).join(" "),
    value("addressExtra"),
    [value("postalCode"), value("city")].filter(Boolean).join(" "),
    value("country"),
  ]
    .filter(Boolean)
    .join("\n");
}

function fromProfile(field: Field, profile: readonly ProfileField[]) {
  const stored = profile.find((item) => item.key === field.key);
  if (
    field.key === "address" &&
    (stored?.structured ||
      (!stored && profile.some((f) => addressParts.some((key) => key === f.key))))
  )
    return { ...field, entries: [structuredAddress(profile)] };
  if (!stored) return field;
  if (field.key === "signature")
    return stored.signature ? { ...field, signature: stored.signature } : field;
  return { ...field, entries: stored.entries.map(entryText) };
}

// Keep job-specific example text until a real application is opened.
// Only mapped, printable values belong in the check or its archived record.
export function reviewFields(mappings: readonly Mapping[], profile: readonly ProfileField[]) {
  return defaultFields(mappings).map((field) => fromProfile(field, profile));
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
    return isProfile(key) ? fromProfile(field, profile) : field;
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

// A corrected project can add passages before an assigned field. Preserve
// the draft only if every match still identifies one unambiguous location.
export function relocateMappings(segments: readonly string[], mappings: readonly Mapping[]) {
  if (!mappings.length) return null;
  const result: Mapping[] = [];
  for (const mapping of mappings) {
    const index = segments.findIndex((text) => text.includes(mapping.match));
    if (index < 0 || segments.findLastIndex((text) => text.includes(mapping.match)) !== index)
      return null;
    result.push({ ...mapping, index });
  }
  return checkMappings(segments, result) ? result.toSorted((a, b) => a.index - b.index) : null;
}

export function validFields(fields: readonly Field[], expected?: readonly Field[]) {
  const keys = new Set(fields.map((f) => f.key));
  return (
    keys.size === fields.length &&
    (!expected || (expected.length === keys.size && expected.every((f) => keys.has(f.key)))) &&
    fields.every(
      (f) =>
        (f.key === "signature" ? f.entries[0] === "" : f.signature === undefined) &&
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

export type Edit = {
  start: number;
  end: number;
  value: string;
  signature?: true;
  rows?: readonly string[];
};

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
      ...(key === "signature" ? { signature: true as const } : {}),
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
    address: "address",
    straße: "street",
    strasse: "street",
    street: "street",
    hausnummer: "houseNumber",
    housenumber: "houseNumber",
    zusatz: "addressExtra",
    adresszusatz: "addressExtra",
    addressextra: "addressExtra",
    plz: "postalCode",
    postalcode: "postalCode",
    ort: "city",
    city: "city",
    land: "country",
    country: "country",
    empfängeradresse: "recipientAddress",
    empfängeranschrift: "recipientAddress",
    recipientaddress: "recipientAddress",
    unterschrift: "signature",
    signature: "signature",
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
      const key = label.toLowerCase().replace(/[-_ ]/g, "");
      const source = Object.hasOwn(hints, key) ? hints[key]! : "text";
      const mapping = { index, match: match[0], label, source };
      if (checkMappings(segments, [mapping])) mappings.push(mapping);
      if (mappings.length >= 160) return mappings;
    }
  }
  return mappings;
}
