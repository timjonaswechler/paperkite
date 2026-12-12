import "~/index.css";
import type { ImportSession } from "@paperkite/contracts/documents";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { requestDocument } from "./documentApi";
import { TemplateImport } from "./TemplateImport";

vi.mock(import("./documentApi"), () => ({ requestDocument: vi.fn() }));

it("resumes a project, saves field edits and retries the check without any model request", async () => {
  await page.viewport(1280, 900);
  let session: ImportSession = {
    type: "session",
    unavailableFonts: [],
    baseId: null,
    id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    revision: 1,
    format: "zip",
    main: null,
    roots: ["main.tex", "cv.tex"],
    files: ["main.tex", "cv.tex", "about.tex"],
    missing: [],
    segments: [],
    proof: null,
    profile: { revision: 0, fields: [] },
    draft: { name: "Example", mappings: [], reviewing: false, profile: null },
  };
  const actions: string[] = [];
  using _network = vi.mocked(requestDocument).mockImplementation(async (request) => {
    actions.push(request.action);
    switch (request.action) {
      case "imports":
        return {
          type: "imports",
          templates: [],
          items: [{ id: session.id, revision: session.revision, name: session.draft.name }],
        };
      case "resumeImport":
        return session;
      case "selectRoot":
        session = {
          ...session,
          main: request.main,
          revision: 2,
          segments: ["Alex"],
          draft: {
            ...session.draft,
            mappings: [{ index: 0, source: "firstName", label: "First name", match: "Alex" }],
          },
        };
        return session;
      case "editImport":
        if (request.revision !== session.revision) return { type: "error", reason: "conflict" };
        session = { ...session, draft: request.draft, revision: request.revision + 1 };
        return { type: "saved" };
      case "previewImport":
      case "checkImport":
        return { type: "error", reason: "renderer" };
      default:
        return { type: "error", reason: "invalid" };
    }
  });
  await using _screen = await render(<TemplateImport kind="cv" />);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Resume Example").click();
  await page.getByRole("combobox", { name: "Main LaTeX file" }).click();
  await page.getByRole("option", { name: "cv.tex" }).click();
  await button("Review profile").click();
  const first = page.getByRole("textbox", { name: "First name", exact: true });
  await first.fill("Casey");
  await button("Continue later").click();
  await button("Resume Example").click();
  await expect.element(first).toHaveValue("Casey");
  await button("Check PDF").click();
  await expect.element(page.getByRole("alert")).toBeVisible();
  await button("Check PDF").click();
  expect(actions.filter((a) => a === "checkImport")).toHaveLength(2);
  expect(actions).not.toContain("approveImport");
  expect(actions).not.toContain("analyze");
  expect(actions).not.toContain("tailor");
});

// Serve the PDF worker as a raw blob to avoid Vite's inline worker source map.
vi.mock(import("pdfjs-dist/build/pdf.worker.min.mjs?url"), async () => {
  const { default: source } = await import("pdfjs-dist/build/pdf.worker.min.mjs?raw");
  return { default: URL.createObjectURL(new Blob([source], { type: "text/javascript" })) };
});

function proof(streams: string[]) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${streams.length} /Kids [${streams.map((_, i) => `${3 + 2 * i} 0 R`).join(" ")}] >>`,
    ...streams.flatMap((content, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 160 120] /Resources << >> /Contents ${4 + 2 * i} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = String(pdf.length).padStart(10, "0");
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset + " 00000 n \n";
  });
  const start = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  return btoa(pdf);
}

it("compares all pages of a resumed revision, locates a half-point change and requires explicit approval", async () => {
  await page.viewport(1280, 900);
  const baseId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const id = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const template = {
    id: baseId,
    kind: "cv",
    format: "tex",
    name: "Atlas",
    version: 1,
    baseId: null,
  } as const;
  const mappings = [{ index: 0, match: "Alex", source: "name", label: "Name" }] as const;
  const line = "10 10 30 1 re f";
  const session: ImportSession = {
    type: "session",
    unavailableFonts: [],
    id,
    baseId,
    revision: 3,
    format: "tex",
    main: null,
    roots: [],
    files: [],
    missing: [],
    segments: ["Alex"],
    draft: { name: "Atlas", mappings, reviewing: false, profile: null },
    profile: { revision: 1, fields: [] },
    proof: proof([line, line + " 72 50 .5 .5 re f", line]),
  };
  using _network = vi.mocked(requestDocument).mockImplementation(async (request) => {
    switch (request.action) {
      case "imports":
        return {
          type: "imports",
          templates: [template],
          items: [{ id, revision: 3, name: "Atlas" }],
        };
      case "resumeImport":
        return session;
      case "template":
        return {
          type: "template",
          template,
          main: null,
          mappings,
          fields: [],
          sourceChanged: false,
          proof: proof([line, line]),
        };
      case "approveImport":
        return { type: "approved", template: { ...template, id, baseId, version: 2 } };
      default:
        return { type: "error", reason: "invalid" };
    }
  });
  const saved = vi.fn();
  await using _screen = await render(<TemplateImport kind="cv" onSaved={saved} />);
  await page.getByRole("button", { name: "Resume Atlas" }).click();
  await expect.element(page.getByText("Changed pages: 2, 3")).toBeVisible();
  const version = page.getByRole("img", { name: "Atlas · Version 1" });
  const mark = version.element().querySelector("path");
  expect(mark?.getAttribute("d")).toContain("M144 128");
  await page.getByRole("checkbox", { name: "Highlight changes" }).click();
  expect(version.element().querySelector("path")).toBeNull();
  await page.getByRole("combobox", { name: "Page", exact: true }).click();
  await page.getByRole("option", { name: "Page 3 · changed" }).click();
  await expect.element(page.getByText("Page added")).toBeVisible();
  expect(saved).not.toHaveBeenCalled();
  await page.getByRole("button", { name: "Approve new version" }).click();
  expect(saved).toHaveBeenCalledWith({ ...template, id, baseId, version: 2 });
  expect(vi.mocked(requestDocument).mock.calls.map(([r]) => r)).toContainEqual({
    action: "approveImport",
    id,
    revision: 3,
    comparedWith: baseId,
  });
});
