import type { FieldSource, Mapping } from "@paperkite/contracts/documents";
import type { Edit } from "@paperkite/core/Documents";
import { projectPath } from "./TexDependencies.ts";
import { parseTable, type Table } from "./LuaTable.ts";
import { splice, texLiteral } from "./TexSource.ts";

function record(value: Table | string | undefined) {
  if (!(value instanceof Map)) throw new Error("Missing CV table");
  return value;
}

function text(value: Table | string | undefined) {
  if (value === undefined) return "";
  if (typeof value !== "string") throw new Error("Expected text");
  return value;
}

function list(value: Table | string | undefined) {
  return value === undefined ? [] : Array.from(record(value).values());
}

function image(
  path: string,
  files: ReadonlyMap<string, Uint8Array>,
  question: (names: string[]) => Error,
) {
  if (!path) return "";
  if (!/^[\p{L}\p{N}_. /-]+\.(?:jpe?g|png)$/iu.test(path)) throw new Error("Missing CV asset");
  if (!files.has(projectPath(path))) throw question([path]);
  return path;
}

function args(...values: string[]) {
  return values.map((value) => "{" + texLiteral(value) + "}").join("");
}

function entry(section: string, content: string) {
  const lines = content.replaceAll("\r", "").split("\n");
  if (section === "skills") {
    const index = content.indexOf(":");
    return (
      "\\cvsmallitem" +
      (index < 0
        ? args("", content)
        : args(content.slice(0, index), content.slice(index + 1).trim()))
    );
  }
  if (lines.length === 1) lines.unshift("");
  if (section === "education") {
    const [date = "", degree = "", subtitle = "", grade = "", ...org] = lines;
    return "\\cveducation" + args(date, degree, subtitle, grade, org.join(" "));
  }
  const [date = "", title = "", org = "", ...details] = lines;
  const items = details.filter(Boolean).map((line) => "\\item " + texLiteral(line));
  return [
    "\\begin{cvdetails}" + args(date, title, org),
    ...(items.length ? ["\\begin{cvbullets}", ...items, "\\end{cvbullets}"] : []),
    "\\end{cvdetails}",
  ].join("\n");
}

const headings = {
  education: "Bildung",
  experience: "Berufliche Erfahrungen",
  skills: "Kenntnisse und Fähigkeiten",
  engagement: "Engagement und Gremienarbeit",
};

// Interpret the declarative CV data and bind it to the TeX layout supplied with the project.
// The loader, validator and formatter scripts never become part of the render input.
export function cvLayout(
  main: string,
  files: ReadonlyMap<string, Uint8Array>,
  read: (path: string) => string,
  question: (names: string[]) => Error,
) {
  const personal = parseTable(read("profile/personal.lua"));
  const education = parseTable(read("profile/education.lua"));
  const profile = parseTable(read("profiles/general.lua"));
  const mappings: Mapping[] = [];
  const segments: string[] = [];
  let total = 0;
  const add = (source: FieldSource, label: string, value: string) => {
    total += value.length;
    if (total > 80000 || value.length > 8000 || mappings.length >= 160)
      throw new Error("Too many CV fields");
    if (!value.trim()) return -1;
    const index = segments.push(value) - 1;
    mappings.push({ index, source, label, match: value });
    return index;
  };
  const get = (key: string) => text(personal.get(key));
  const first = add("firstName", "Vorname", get("first_name"));
  const last = add("lastName", "Nachname", get("last_name"));
  const address = add(
    "address",
    "Adresse",
    [get("street"), [get("postalcode"), get("city")].filter(Boolean).join(" ")].join("\n"),
  );
  const phone = add("phone", "Telefon", get("phone"));
  const email = add("email", "E-Mail", get("email"));
  const birthday = add("text", "Geburtstag", get("birthday"));
  const birthplace = add("text", "Geburtsort", get("birthplace"));
  const photo = image(get("photo"), files, question);
  const placeholder = /^\{\{(?:Unterschrift|Signature)\}\}$/i.test(get("signature"));
  const signature = placeholder ? "" : image(get("signature"), files, question);
  const keys = list(personal.get("sections")).map(text);
  if (new Set(keys).size !== keys.length) throw new Error("Repeated CV section");
  const sections = keys.map((key) => {
    if (key !== "skills" && key !== "education" && key !== "experience" && key !== "engagement")
      throw new Error("Unknown CV section");
    const rows =
      key === "education"
        ? list(personal.get("education")).map((id) => record(education.get(text(id))))
        : list(profile.get(key)).map(record);
    if (rows.length > 60) throw new Error("Too many CV entries");
    const indices = rows.map((row, i) => {
      const column = (name: string) => text(row.get(name));
      if (key === "skills")
        return add(
          key,
          "Kenntnisse",
          column("label") + ": " + list(row.get("items")).map(text).join(", "),
        );
      if (key === "education")
        return add(
          key,
          "Ausbildung",
          ["date", "degree", "subtitle", "grade", "org"].map(column).join("\n"),
        );
      const value = [
        ...["date", "title", "org"].map(column),
        ...list(row.get("bullets")).map(text),
      ].join("\n");
      return key === "experience"
        ? add(key, "Berufserfahrung", value)
        : add("text", "Engagement " + (i + 1), value);
    });
    return { key, indices, title: headings[key] };
  });
  // Append so existing numeric assignments stay stable. Original embedded images remain the default.
  const signatureIndex = personal.has("signature") ? segments.push("{{Unterschrift}}") - 1 : -1;
  if (placeholder)
    mappings.push({
      index: signatureIndex,
      source: "signature",
      label: "Unterschrift",
      match: "{{Unterschrift}}",
    });
  const start = main.indexOf("\\begin{luacode}");
  const end = main.indexOf("\\end{luacode}", start);
  if (start < 0 || end < 0 || first < 0 || last < 0) throw new Error("Incomplete CV project");
  const prefix = main
    .slice(0, start)
    .replace(/\\usepackage\{([^{}]*)\}/g, (_, packages: string) => {
      const rest = packages.split(",").filter((p) => p.trim() !== "luacode");
      return rest.length ? "\\usepackage{" + rest.join(",") + "}" : "";
    });
  const suffix = main.slice(end + "\\end{luacode}".length);
  // Only accept a literal RGB triple for the accent, never a command or expression.
  const rgb = files.has("lua/formatter.lua")
    ? /\\AkzentFarbe\{(\d{1,3},\s*\d{1,3},\s*\d{1,3})\}/.exec(read("lua/formatter.lua"))?.[1]
    : undefined;
  return {
    segments,
    mappings,
    render(edits: Map<number, Edit[]>) {
      for (const [index, list] of edits)
        if (list.some((e) => e.signature) && index !== signatureIndex)
          throw new Error("CV signature must use the signature slot");
      const signed = edits.get(signatureIndex)?.some((e) => e.signature);
      const field = (index: number) => splice(segments[index] ?? "", edits.get(index) ?? []);
      const [street = "", ...rest] = field(address).split("\n");
      const cityLine = rest.join(" ");
      const output = [
        prefix,
        rgb ? "\\AkzentFarbe{" + rgb + "}" : "",
        "\\Name" + args(field(first), field(last)),
        "\\Strasse" + args(street),
        "\\PlzOrt" + args(cityLine),
        "\\Ort" + args(cityLine.replace(/^\d+\s+/, "")),
        "\\TelefonNummer" + args(field(phone)),
        "\\Email" + args(field(email)),
        "\\Geburtstag" + args(field(birthday)),
        "\\Geburtsort" + args(field(birthplace)),
        "\\FotoPfad{" + photo + "}",
        "\\SignaturPfad{" + (signed ? "paperkite-signature.png" : signature) + "}",
        "\\Header",
      ];
      for (const section of sections) {
        const rows = section.indices
          .flatMap((index) => {
            const edit = edits.get(index)?.[0];
            return edit?.rows && edit.start === 0 && edit.end === segments[index]?.length
              ? edit.rows
              : [field(index)];
          })
          .filter((value) => value.trim());
        if (!rows.length) continue;
        output.push(
          "\\begin{Abschnitt}" + args(section.title),
          ...rows.map((row) => entry(section.key, row)),
          "\\end{Abschnitt}",
        );
      }
      return [...output, "\\Unterschrift", suffix].join("\n");
    },
  };
}
