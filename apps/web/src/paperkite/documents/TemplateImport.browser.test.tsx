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
