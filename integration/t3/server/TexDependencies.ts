import * as Schema from "effect/Schema";

export class ProjectQuestion extends Schema.TaggedError<ProjectQuestion>()("ProjectQuestion", {
  main: Schema.NullOr(Schema.String),
  roots: Schema.Array(Schema.String),
  files: Schema.Array(Schema.String),
  missing: Schema.Array(Schema.String),
}) {}

export function projectPath(value: string) {
  const name = value.trim().replace(/^\.\//, "");
  if (
    !name ||
    name.length > 240 ||
    name.split("/").some((part) => !/^[\p{L}\p{N}_][\p{L}\p{N}_ .-]*$/u.test(part))
  )
    throw new Error("Unsafe project reference");
  return name;
}

// Collect literal references only. The isolated renderer handles package and macro expansion.
export function dependencies(
  main: string,
  sources: ReadonlyMap<string, string>,
  files: ReadonlySet<string>,
  styles: Set<string>,
) {
  const seen = new Set<string>();
  const missing = new Set<string>();
  const directories = new Set([""]);
  const images = new Set<string>();
  function visit(path: string) {
    if (seen.has(path)) return;
    seen.add(path);
    const text = sources.get(path);
    if (text === undefined) {
      // Supplied by TeX Live. A project copy, if present, still takes precedence.
      if (path === "glyphtounicode.tex") return;
      missing.add(path);
      return;
    }
    for (const token of text.matchAll(
      /%[^\n\r]*|\\%|\\end\{document\}|\\(input|include|includegraphics\*?|graphicspath|usepackage|RequirePackage|documentclass)\s*(?:\[[^\]]*\]\s*)?\{((?:[^{}]|\{[^{}]*\})*)\}|\\input\s+([^\s%{}]+)/g,
    )) {
      if (token[0] === "\\end{document}") break;
      const command = token[1] ?? "input";
      const value = token[2] ?? token[3];
      if (!value) continue;
      if (/(?:^|\/)\.\.(?:\/|$)|^\\\\/.test(value)) throw new Error("Unsafe project reference");
      if (command === "graphicspath") {
        for (const part of value.matchAll(/\{([^{}]+)\}/g)) {
          const dir = part[1]!.replace(/\/$/, "");
          if (dir !== ".") directories.add(projectPath(dir) + "/");
          if (directories.size > 64) throw new Error("Too many graphics directories");
        }
      } else if (command.startsWith("includegraphics")) {
        if (!value.includes("#") && !value.startsWith("\\")) images.add(projectPath(value));
      } else if (command === "input" || command === "include") {
        if (value.includes("#") || value.startsWith("\\")) continue;
        const name = projectPath(value);
        visit(projectPath(/\.(tex|def|sty|cls)$/i.test(name) ? name : name + ".tex"));
      } else {
        for (const item of value.split(",")) {
          if (!item.trim() || /[\\#]/.test(item)) continue;
          const file = projectPath(item) + (command === "documentclass" ? ".cls" : ".sty");
          if (sources.has(file) || file.includes("/")) visit(file);
          else if (file.endsWith(".sty")) styles.add(file);
        }
      }
      if (missing.size + images.size > 512) throw new Error("Too many dependencies");
    }
  }
  visit(main);
  for (const image of images) {
    const candidates = /\.(png|jpe?g|pdf)$/i.test(image)
      ? [image]
      : [".jpg", ".jpeg", ".png", ".pdf"].map((ext) => image + ext);
    if (![...directories].some((dir) => candidates.some((file) => files.has(dir + file))))
      missing.add(image);
  }
  return [...missing];
}
