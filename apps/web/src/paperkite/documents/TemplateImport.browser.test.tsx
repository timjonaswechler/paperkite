import "~/index.css";
import type { ImportSession } from "@paperkite/contracts/documents";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { makeServerConfig } from "../../../test/fakeServer";
import { SettingsScopeProvider } from "../../components/settings/SettingsScopeContext";
import { useServerScope } from "../../state/session";
import { readServer, useServer, useServerProviders } from "../../state/environments";
import { render } from "../../../test/render";
import { requestDocument } from "./documentApi";
import { TemplateImport, TemplateSettingsPanel } from "./TemplateImport";

vi.mock(import("../../state/session"), { spy: true });
vi.mock(import("../../state/environments"), { spy: true });
vi.mock(import("./documentApi"), () => ({ requestDocument: vi.fn() }));

function drop(target: Element, ...names: string[]) {
  const dataTransfer = new DataTransfer();
  for (const name of names) dataTransfer.items.add(new File([name], name));
  for (const type of ["dragenter", "dragover", "drop"]) {
    const event = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  }
}

function incompleteZip(id: string): ImportSession {
  return {
    type: "session",
    id,
    revision: 1,
    baseId: null,
    format: "zip",
    main: "main.tex",
    roots: ["main.tex"],
    files: ["main.tex"],
    unavailableFonts: [],
    missing: ["logo.png"],
    segments: [],
    proof: null,
    profile: { revision: 0, fields: [] },
    draft: { name: "Letter", mappings: [], reviewing: false, profile: null },
  };
}

it("rejects blocked and ambiguous drops, then imports and corrects only the targeted draft", async () => {
  const id = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const session = incompleteZip(id);
  using network = vi.mocked(requestDocument).mockImplementation(async (request) => {
    if (request.action === "imports") return { type: "imports", templates: [], items: [] };
    if (request.action === "beginImport") return session;
    if (request.action === "replaceImport")
      return { ...session, revision: 2, missing: ["signature.png"] };
    return { type: "error", reason: "invalid" };
  });
  await using _screen = await render(
    <>
      <fieldset disabled>
        <TemplateImport kind="cv" />
      </fieldset>
      <TemplateSettingsPanel />
    </>,
    { router: "/settings/document-templates" },
  );
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  drop(page.getByText("or drop a file here").first().element(), "Blocked.tex");
  const cover = page
    .getByRole("group", { name: "Cover letter" })
    .getByText("Drop a file here")
    .element();
  drop(cover, "One.tex", "Two.tex");
  await expect.element(page.getByRole("alert")).toHaveTextContent("Import one file at a time.");
  drop(cover, "Document.pdf");
  await expect.element(page.getByText(/Choose a DOCX/)).toBeVisible();
  drop(cover, "Letter.ZIP");
  await expect.element(page.getByText("logo.png")).toBeVisible();
  drop(button("Upload corrected file").element(), "Fixed.zip");
  await expect.element(page.getByText("signature.png")).toBeVisible();
  expect(
    network.mock.calls
      .map(([r]) => r)
      .filter((r) => r.action !== "imports" && r.action !== "analysisSettings"),
  ).toEqual([
    {
      action: "beginImport",
      id: expect.any(String),
      kind: "cover",
      name: "Letter",
      original: { format: "zip", data: btoa("Letter.ZIP") },
    },
    {
      action: "replaceImport",
      id,
      revision: 1,
      original: { format: "zip", data: btoa("Fixed.zip") },
    },
  ]);
});

it("checks an unconfirmed upload by its own ID before accepting a second file", async () => {
  const uploads: string[] = [];
  const checks: string[] = [];
  using _network = vi.mocked(requestDocument).mockImplementation(async (request) => {
    if (request.action === "imports") return { type: "imports", templates: [], items: [] };
    if (request.action === "beginImport") {
      uploads.push(request.id);
      return { type: "error", reason: "storage" };
    }
    if (request.action === "resumeImport") {
      checks.push(request.id);
      if (uploads.length === 1) return { type: "error", reason: "conflict" };
      if (checks.length === 2) return { type: "error", reason: "storage" };
      return incompleteZip(request.id);
    }
    return { type: "error", reason: "invalid" };
  });
  await using _screen = await render(<TemplateSettingsPanel />, {
    router: "/settings/document-templates",
  });
  const group = page.getByRole("group", { name: "Cover letter", exact: true });
  const choose = group.getByRole("button", { name: "Choose file" });
  const area = group.getByText("Drop a file here");
  drop(area.element(), "Letter.zip");
  await expect
    .element(group.getByRole("alert"))
    .toHaveTextContent("No draft found. Choose the file again.");
  await expect.element(choose).toBeEnabled();
  drop(area.element(), "Letter.zip");
  const check = group.getByRole("button", { name: "Check upload" });
  await expect.element(check).toBeVisible();
  await expect.element(choose).toBeDisabled();
  drop(area.element(), "Letter.zip");
  await check.click();
  await expect.element(page.getByText("logo.png")).toBeVisible();
  expect(uploads).toHaveLength(2);
  expect(uploads[0]).not.toBe(uploads[1]);
  expect(checks).toEqual([uploads[0], uploads[1], uploads[1]]);
});

it("allows retrying the same CV from the file picker after a failed import", async () => {
  using network = vi.mocked(requestDocument).mockImplementation(async (request) => {
    if (request.action === "imports") return { type: "imports", templates: [], items: [] };
    return { type: "error", reason: "invalid" };
  });
  await using _screen = await render(<TemplateSettingsPanel />, {
    router: "/settings/document-templates",
  });
  const row = page.getByRole("group", { name: "CV", exact: true });
  const input = row.element().querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File(["Example"], "Example.odt");
  expect(input.multiple).toBe(false);
  for (const attempt of [1, 2]) {
    await userEvent.upload(input, file);
    await vi.waitFor(() => {
      const imports = network.mock.calls.map(([r]) => r).filter((r) => r.action === "beginImport");
      expect(imports).toHaveLength(attempt);
      expect(imports.at(-1)).toMatchObject({ kind: "cv", original: { format: "odt" } });
    });
    await expect.element(row.getByRole("button", { name: "Choose file" })).toBeEnabled();
    expect(input.value).toBe("");
  }
});

it("keeps the existing assignments and a private, optional chat question after failed field detection", async () => {
  await page.viewport(375, 812);
  const existing = {
    index: 0,
    match: "Private name",
    source: "firstName",
    label: "Personal field",
  } as const;
  const session: ImportSession = {
    type: "session",
    id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    revision: 1,
    baseId: null,
    format: "odt",
    main: null,
    files: [],
    roots: [],
    unavailableFonts: [],
    missing: [],
    segments: [existing.match, "Private job"],
    proof: null,
    profile: {
      revision: 0,
      fields: [{ key: "firstName", label: "First name", entries: ["Private profile"] }],
    },
    draft: { name: "Private file", mappings: [existing], reviewing: false, profile: null },
  };
  let attempts = 0;
  using network = vi.mocked(requestDocument).mockImplementation(async (request) => {
    switch (request.action) {
      case "imports":
        return { type: "imports", templates: [], items: [] };
      case "beginImport":
        return session;
      case "previewImport":
        return { type: "pdf", data: proof(["72 50 2 2 re f"]) };
      case "analyze":
        attempts++;
        return attempts === 1
          ? { type: "error", reason: "agent" }
          : { type: "analysis", mappings: [] };
      case "editImport":
        return { type: "saved" };
      default:
        return { type: "error", reason: "invalid" };
    }
  });
  await using _screen = await render(<TemplateImport kind="cv" />);
  using copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  drop(page.getByText("or drop a file here").element(), "Private file.odt");
  const detect = button("Detect fields with Codex");
  await expect.element(detect).toBeVisible();
  const prepare = button("Prepare a question for chat");
  await expect.element(prepare).not.toBeInTheDocument();
  await detect.click();
  await expect.element(prepare).toBeVisible();
  await expect.element(page.getByText("Field detection failed.")).toBeVisible();
  await expect.element(button("Upload corrected file")).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("textbox", { name: "Field label" }))
    .toHaveValue(existing.label);
  await expect.element(page.getByText("Private job")).not.toBeInTheDocument();
  expect(attempts).toBe(1);
  const before = network.mock.calls.length;
  await prepare.click();
  const question = page.getByRole("textbox", { name: "Question for chat" });
  await expect.element(question).toHaveFocus();
  const original = (question.element() as HTMLTextAreaElement).value;
  expect(original).toContain("ODT");
  expect(original).toContain("field detection");
  expect(original).not.toContain("Private");
  expect(original).not.toContain(existing.label);
  expect(original).not.toContain(session.id);
  await question.fill("Unsaved question");
  await button("Discard").click();
  await expect.element(question).not.toBeInTheDocument();
  expect(copy).not.toHaveBeenCalled();
  await prepare.click();
  await expect.element(question).toHaveValue(original);
  await question.fill("   ");
  await expect.element(button("Copy question")).toBeDisabled();
  await question.fill("Help me match a job title.");
  await button("Copy question").click();
  await vi.waitFor(() => expect(copy).toHaveBeenCalledWith("Help me match a job title."));
  expect(copy).toHaveBeenCalledTimes(1);
  await expect.element(button("Copied")).toBeVisible();
  await button("Discard").click();
  await button("Assign manually").click();
  await expect.element(prepare).not.toBeInTheDocument();
  await expect.element(page.getByText("Private job")).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "Editable fields (1)" })).toHaveFocus();
  expect(network.mock.calls).toHaveLength(before);
  await detect.click();
  await expect.element(prepare).toBeVisible();
  await expect
    .element(page.getByRole("textbox", { name: "Text to replace" }))
    .toHaveValue(existing.match);
  await expect.element(page.getByText("No template fields detected.")).toBeVisible();
  expect(network.mock.calls.slice(before).map(([r]) => r.action)).toEqual(["analyze"]);
  await button("Assign manually").click();
  await button("Add field").last().click();
  await vi.waitFor(() =>
    expect(network.mock.calls.at(-1)?.[0]).toMatchObject({
      action: "editImport",
      draft: { mappings: [existing, { index: 1, match: "Private job" }] },
    }),
  );
  expect(attempts).toBe(2);
});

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
          items: [
            {
              id: session.id,
              revision: session.revision,
              name: session.draft.name,
              format: session.format,
            },
          ],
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
  expect(actions).not.toContain("shareDraft");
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
          items: [{ id, revision: 3, name: "Atlas", format: "tex" }],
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
it("requires a user action for each package download and for build.sh, then retries the preview", async () => {
  const id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  let session: ImportSession = {
    type: "session",
    id,
    revision: 1,
    baseId: null,
    format: "zip",
    main: "main.tex",
    roots: ["main.tex"],
    files: ["main.tex", "build.sh"],
    missing: [],
    unavailableFonts: [],
    proof: null,
    segments: ["Alex"],
    script: 'pdflatex "$1"',
    build: { engine: "pdflatex", release: "2025", packages: [] },
    profile: { revision: 0, fields: [] },
    draft: { name: "Example", mappings: [], reviewing: false, profile: null },
  };
  using network = vi.mocked(requestDocument).mockImplementation(async (request) => {
    if (request.action === "imports") return { type: "imports", templates: [], items: [] };
    if (request.action === "beginImport") return session;
    if (request.action === "previewImport")
      return {
        type: "question",
        roots: [],
        missing: session.revision === 1 ? ["tcrm1000"] : ["private.cls"],
      };
    if (request.action === "installTex" || request.action === "enableScript") {
      session = {
        ...session,
        revision: session.revision + 1,
        build: {
          release: "2025",
          engine: request.action === "enableScript" ? "script" : "pdflatex",
          packages: ["cm-super"],
        },
      };
      return session;
    }
    return { type: "error", reason: "invalid" };
  });
  await using _screen = await render(<TemplateSettingsPanel />, {
    router: "/settings/document-templates",
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  drop(page.getByRole("heading", { name: "CV", exact: true }).element(), "Example.zip");
  await expect.element(page.getByText("cm-super (64.6 MB)")).toBeVisible();
  expect(network.mock.calls.find(([r]) => r.action === "beginImport")?.[0]).toMatchObject({
    kind: "cv",
    name: "Example",
  });
  expect(
    network.mock.calls.some(([r]) => r.action === "installTex" || r.action === "enableScript"),
  ).toBe(false);
  await button("Download and retry").click();
  await expect.element(page.getByText("private.cls")).toBeVisible();
  await expect.element(button("Download and retry")).not.toBeInTheDocument();
  await page.getByText("PDF settings", { exact: false }).click();
  await expect.element(page.getByText('pdflatex "$1"')).toBeVisible();
  await button("Allow build.sh for this version and retry").click();
  await expect
    .poll(() =>
      network.mock.calls
        .map(([r]) => r)
        .filter((r) => ["previewImport", "installTex", "enableScript"].includes(r.action)),
    )
    .toEqual([
      { action: "previewImport", id, revision: 1 },
      { action: "installTex", id, revision: 1, packages: ["cm-super"], confirmed: true },
      { action: "previewImport", id, revision: 2 },
      { action: "enableScript", id, revision: 2, confirmed: true },
      { action: "previewImport", id, revision: 3 },
    ]);
});

it("keeps CV and letter searches independent and previews and saves cover instructions", async () => {
  await page.viewport(950, 820);
  const serverConfig = makeServerConfig();
  const server = readServer();
  using _scope = vi.mocked(useServerScope).mockReturnValue(true);
  using _server = vi.mocked(useServer).mockReturnValue({
    ...server,
    serverConfig,
    connection: { ...server.connection, phase: "connected" },
  });
  using _providers = vi.mocked(useServerProviders).mockReturnValue(serverConfig.providers);
  const defaults: { cv: string | null; cover: string | null } = { cv: null, cover: "classic" };
  const template = { format: "docx", version: 1, baseId: null } as const;
  let enabled = true;
  let automatic = false;
  let instructions = "";
  using network = vi.mocked(requestDocument).mockImplementation(async (request) => {
    if (request.action === "analysisSettings")
      return {
        type: "settings",
        settings: {
          revision: 1,
          enabled: request.purpose ? automatic : enabled,
          selection: null,
          ...(request.purpose && { instructions }),
        },
      };
    if (request.action === "saveAnalysisSettings") {
      if (request.purpose) {
        automatic = request.settings.enabled;
        instructions = request.settings.instructions ?? "";
      } else enabled = request.settings.enabled;
      return {
        type: "settings",
        settings: { ...request.settings, revision: request.settings.revision + 1 },
      };
    }
    if (request.action === "imports") {
      const { kind } = request;
      return {
        type: "imports",
        templates:
          kind === "cv"
            ? [
                { ...template, id: "compact", name: "Compact", kind },
                { ...template, id: "project", name: "Projects", kind, format: "zip" },
              ]
            : [{ ...template, id: "classic", name: "Classic", kind }],
        items: [],
        selectedId: defaults[kind],
      };
    }
    if (request.action === "selectTemplate" && request.previous === defaults[request.kind]) {
      defaults[request.kind] = request.id;
      return { type: "saved" };
    }
    return { type: "error", reason: "invalid" };
  });
  await using _screen = await render(
    <SettingsScopeProvider search={{}} onChange={() => {}}>
      <TemplateSettingsPanel />
    </SettingsScopeProvider>,
    { router: "/settings/document-templates" },
  );
  const cv = page.getByRole("group", { name: "CV", exact: true });
  const letter = page.getByRole("group", { name: "Cover letter", exact: true });
  for (const section of [cv, letter]) {
    await expect
      .element(section.getByText("Paperkite keeps the original file", { exact: false }))
      .toBeVisible();
  }
  const toggle = page.getByRole("switch", { name: "AI suggestions for template fields" });
  await expect.element(toggle).toBeChecked();
  await page.getByText("Codex (default)").click();
  await page.getByRole("option", { name: /GPT-5[.]5/ }).click();
  await expect
    .poll(() => network.mock.calls.map(([r]) => r).find((r) => r.action === "saveAnalysisSettings"))
    .toMatchObject({
      settings: { enabled: true, selection: { instanceId: "codex", model: "gpt-5.5" } },
    });
  await toggle.click();
  await expect.element(toggle).not.toBeChecked();
  expect(enabled).toBe(false);
  expect(
    network.mock.calls
      .map(([r]) => r)
      .filter((r) => r.action === "saveAnalysisSettings")
      .at(-1),
  ).toMatchObject({
    settings: { revision: 2, enabled: false, selection: { instanceId: "codex", model: "gpt-5.5" } },
  });
  await toggle.click();
  await expect.element(toggle).toBeChecked();
  await expect.element(page.getByRole("button", { name: /GPT-5[.]5/ })).toBeVisible();
  const auto = page.getByRole("switch", { name: "Draft automatically for new applications" });
  await expect
    .element(
      page.getByText("the AI provider receives job details and qualifications", { exact: false }),
    )
    .toBeVisible();
  const advanced = page.getByRole("button", { name: "Advanced", exact: true });
  await expect.element(auto).not.toBeChecked();
  await expect.element(advanced).not.toBeInTheDocument();
  await auto.click();
  await expect.element(auto).toBeChecked();
  expect(automatic).toBe(true);
  await expect.element(advanced).toHaveAttribute("aria-expanded", "false");
  await advanced.click();
  const field = page.getByRole("textbox", { name: "Cover letter instructions" });
  const preview = page.getByRole("region", { name: "Prompt preview" });
  await expect.element(preview).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Show prompt", exact: true }).click();
  await expect.element(preview).toBeVisible();
  expect(preview.element().textContent).toContain("{{posting}}");
  expect(preview.element().textContent).toContain("{{qualifications}}");
  expect(preview.element().querySelector("textarea, input, [contenteditable]")).toBeNull();
  const preference = "Keep the letter short. Mention React where relevant.";
  await field.fill(preference);
  await vi.waitFor(() => expect(preview.element().textContent).toContain(preference));
  expect(instructions).toBe("");
  await advanced.click();
  await expect.element(field).not.toBeInTheDocument();
  await advanced.click();
  await expect.element(field).toHaveValue(preference);
  await auto.click();
  const guard = page.getByRole("alertdialog", { name: "Unsaved changes" });
  await guard.getByRole("button", { name: "Keep editing" }).click();
  await expect.element(auto).toBeChecked();
  await expect.element(field).toHaveValue(preference);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .element(page.getByRole("button", { name: "Reset cover letter instructions" }))
    .toBeVisible();
  expect(instructions).toBe(preference);
  await auto.click();
  await expect.element(advanced).not.toBeInTheDocument();
  await auto.click();
  await advanced.click();
  await expect.element(field).toHaveValue(preference);
  await page.viewport(375, 820);
  await expect.element(cv.getByRole("searchbox")).toHaveAttribute("placeholder", "Search");
  await expect.element(preview).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Show prompt", exact: true }).click();
  await expect.element(preview).toBeVisible();
  expect(preview.element().scrollWidth).toBeLessThanOrEqual(preview.element().clientWidth);
  expect(preview.element().scrollHeight).toBeLessThanOrEqual(preview.element().clientHeight);
  expect(_screen.container.scrollWidth).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Reset cover letter instructions" }).click();
  await expect.element(field).toHaveValue("");
  expect(preview.element().textContent).not.toContain(preference);
  expect(instructions).toBe("");
  await advanced.click();
  await page.viewport(950, 820);
  await _screen.router!.navigate({ hash: "cover-letter-instructions" });
  await expect.element(field).toBeVisible();
  await expect.element(advanced).toHaveAttribute("aria-expanded", "true");
  await advanced.click();
  await expect.element(toggle).toBeChecked();
  await cv.getByRole("searchbox").fill("projects");
  await expect.element(cv.getByText("Compact")).not.toBeInTheDocument();
  await expect.element(letter.getByText("Classic")).toBeVisible();
  await cv.getByRole("button", { name: "Set as default", exact: true }).click();
  await expect.element(cv.getByRole("button", { name: "Default", exact: true })).toBeDisabled();
  await expect.element(letter.getByRole("button", { name: "Default", exact: true })).toBeDisabled();
  expect(defaults).toEqual({ cv: "project", cover: "classic" });
  await cv.getByRole("button", { name: "More actions · Projects" }).click();
  await expect.element(page.getByRole("menuitem", { name: "Download", exact: true })).toBeVisible();
  await page.getByRole("menuitem", { name: "Clear default" }).click();
  await expect
    .element(cv.getByRole("button", { name: "Set as default", exact: true }))
    .toBeEnabled();
  expect(defaults).toEqual({ cv: null, cover: "classic" });
  expect(network.mock.calls.some(([r]) => r.action === "analyze")).toBe(false);
});
