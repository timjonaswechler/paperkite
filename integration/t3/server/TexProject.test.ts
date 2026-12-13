import { expect, it } from "@effect/vitest";
import { DocumentRequest } from "@paperkite/contracts/documents";
import { defaultFields, suggestions } from "@paperkite/core/Documents";
import * as Schema from "effect/Schema";
import JSZip from "jszip";
import { readSource } from "./DocumentSource.ts";

const isDocumentRequest = Schema.is(DocumentRequest);
const document = (body: string) =>
  "\\documentclass{article}\n\\begin{document}\n" + body + "\n\\end{document}";
async function project(files: Record<string, string>, configure?: (zip: JSZip) => void) {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(files)) zip.file(path, content);
  configure?.(zip);
  return {
    format: "zip" as const,
    data: await zip.generateAsync({ type: "base64", compression: "DEFLATE", platform: "UNIX" }),
  };
}

it("binds nested TeX includes in document order and keeps unrelated text out of the field list", async () => {
  const original = await project({
    "letter/main.tex": document("Introduction\n\\input{parts/about}\n% \\input{missing}\nClosing"),
    "letter/parts/about.tex": "{{Name}}\n\\include{parts/company.tex}",
    "letter/parts/company.tex": "{{Firma}}",
    "letter/other.tex": document("Other version"),
    "letter/graphics/logo.png": "example",
    "letter/build/stale.pdf": "not the preview",
    "letter/build.sh": "exit 1",
    "letter/.env": "ignored",
    "__MACOSX/._letter": "ignored",
  });
  expect(isDocumentRequest({ action: "inspect", original })).toBe(true);
  const source = await readSource(original);
  expect(source.segments).toEqual(["Introduction", "{{Name}}", "{{Firma}}", "Closing"]);
  const mappings = suggestions(source.segments);
  const fields = defaultFields(mappings).map((f) => ({
    ...f,
    entries: [f.key === "name" ? "A & B" : "Test_1%"],
  }));
  const archive = await JSZip.loadAsync(await source.populate(mappings, fields));
  expect(await archive.file("parts/company.tex")!.async("string")).toBe("Test\\_1\\%");
  expect(await archive.file("parts/about.tex")!.async("string")).toContain("A \\& B");
  expect(await archive.file("graphics/logo.png")!.async("string")).toBe("example");
  expect(archive.file("paperkite-main.tex")).not.toBeNull();
  expect(archive.file(/(?:\.sh|\.env|\.pdf|__MACOSX)/)).toHaveLength(0);
  const fresh = await JSZip.loadAsync(await source.populate([], []));
  expect(await fresh.file("parts/company.tex")!.async("string")).toBe("{{Firma}}");
});

const cvFiles = {
  "CV.tex":
    "\\documentclass{article}\n\\usepackage{fontspec,luacode}\n\\begin{document}\n\\begin{luacode}neverRun()\\end{luacode}\n\\end{document}",
  "profile/personal.lua":
    'return { first_name="Alex", last_name="Example", sections={"education","experience","skills"}, education={"course"}, photo="assets/example.jpg" }',
  "profile/education.lua":
    'return {course={date="2010",degree="BA",org="School"}, unused={degree="Unused"}}',
  "profiles/general.lua":
    'return {experience={{date="2019",title="Engineer",org="Shop",bullets={"Quality & design"}}}, skills={{label="Languages",items={"English","German"}}}}',
  "profiles/other.lua": 'return {private="unselected"}',
  "assets/example.jpg": "example",
  "lua/formatter.lua": "neverRun()",
};

it("imports selected CV data without Lua execution and renders added or hidden rows as separate layout elements", async () => {
  const source = await readSource(await project(cvFiles));
  expect(source.segments).toEqual([
    "Alex",
    "Example",
    "2010\nBA\n\n\nSchool",
    "2019\nEngineer\nShop\nQuality & design",
    "Languages: English, German",
  ]);
  const mappings = source.mappings!;
  const fields = defaultFields(mappings).map((f) => {
    if (f.key === "firstName") return { ...f, entries: ["Test \\input{example}"] };
    if (f.key === "education") return { ...f, hidden: [0] };
    if (f.key === "experience")
      return { ...f, entries: [...f.entries, "2020\nNew role\nStudio\nTask"] };
    return f;
  });
  const result = await JSZip.loadAsync(await source.populate(mappings, fields));
  expect(Object.keys(result.files).toSorted()).toEqual(["assets/example.jpg", "paperkite-xe.tex"]);
  const body = await result.file("paperkite-xe.tex")!.async("string");
  expect(body).toContain("\\Name{Test \\textbackslash{}input\\{example\\}}{Example}");
  expect(body).toContain("\\begin{cvdetails}{2019}{Engineer}{Shop}");
  expect(body).toContain("\\item Quality \\& design");
  expect(body).toContain("\\begin{cvdetails}{2020}{New role}{Studio}");
  expect(body).not.toMatch(/luacode|neverRun|School|unused|unselected/i);
});

it("rejects ambiguous projects, unsafe ZIP members and unsupported scripts in data tables", async () => {
  const main = document("Name");
  for (const item of [
    project({ "a.tex": main, "b.tex": main }),
    project({ "main.tex": document("\\input{missing}") }),
    project({ "main.tex": document("\\input{child}"), "child.tex": "\\input{main}" }),
    project({ "main.tex": main, "../outside.tex": main }),
    project({ "main.tex": main, "MAIN.TEX": main }),
    project({ "main.tex": main, "paperkite-main.pdf": "fake" }),
    project({ "main.tex": main, "huge.tex": "x".repeat(300001) }),
    project({ "main.tex": main }, (z) =>
      z.file("link.tex", "main.tex", { unixPermissions: 0o120777 }),
    ),
    project({ ...cvFiles, "profile/personal.lua": "return readFile()" }),
    project({ ...cvFiles, "profiles/general.lua": "return {}; execute()" }),
    project({ ...cvFiles, "profile/education.lua": "return {a='duplicate',a='key'}" }),
  ])
    await expect(readSource(await item)).rejects.toThrow();
});

it("asks even with main.tex, resolves assets and preserves the selected nested root", async () => {
  const zip = await project({
    "main.tex": document("Other"),
    "cv/resume.tex": document(
      "\\graphicspath{{img/}}\n\\includegraphics[width=2cm]{logo}\n\\input{about}",
    ),
    "cv/about.tex": "{{Name}}",
    "cv/img/logo.png": "logo",
    "comment.tex": "% \\begin{document} X \\end{document}",
  });
  await expect(readSource(zip, null)).rejects.toMatchObject({
    main: null,
    roots: ["main.tex", "cv/resume.tex"],
    missing: [],
  });
  await expect(readSource(zip, "cv/about.tex")).rejects.toThrow();
  const result = await readSource(zip, "cv/resume.tex");
  expect(result.main).toBe("cv/resume.tex");
  expect(result.segments).toContain("{{Name}}");
  expect(result.segments).not.toContain("Other");
  const archive = await JSZip.loadAsync(await result.populate([], []));
  expect(archive.file("img/logo.png")).not.toBeNull();
  expect(archive.file("main.tex")).toBeNull();
});

it("names missing inputs and images and refuses unsafe references before rendering", async () => {
  const text = document(
    "{{Name}}\n\\input{parts/about}\n\\includegraphics[width=2cm]{img/logo.png}",
  );
  for (const file of [
    await project({ "main.tex": text }),
    { format: "tex" as const, data: Buffer.from(text).toString("base64") },
  ])
    await expect(readSource(file, null)).rejects.toMatchObject({
      missing: ["parts/about.tex", "img/logo.png"],
    });
  for (const path of [
    "../x",
    "/tmp/x",
    "https://example.org/a",
    "./a/../../x",
    "C:/temp/file",
    "dir\\foo",
  ]) {
    for (const cmd of ["input", "includegraphics"]) {
      const zip = await project({ "main.tex": document("Name\n\\" + cmd + "{" + path + "}") });
      await expect(readSource(zip, null)).rejects.toThrow("Unsafe project reference");
    }
  }
  const tooMany = await project({ "main.tex": document("Example") }, (z) => {
    for (let i = 0; i < 512; i++) z.file("file" + i + ".tex", "test");
  });
  await expect(readSource(tooMany, null)).rejects.toThrow("Too many project files");
});
