import { ChatContextBanner } from "../ChatContextBanner";
import { ChatDocumentProvider } from "./ChatDocumentReview";
import "~/index.css";
import type { DocumentKind } from "@paperkite/contracts/documents";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { ApplicationDocuments } from "./ApplicationDocuments";
import { NewApplicationTemplates, useApplicationTemplates } from "./NewApplicationTemplates";
import { requestDocument, requestLetter } from "./documentApi";

vi.mock(import("./documentApi"), () => ({ requestDocument: vi.fn(), requestLetter: vi.fn() }));

const choices = (kind: DocumentKind) =>
  ["Classic", "Modern"].map((name, index) => ({
    id: kind + index,
    name,
    kind,
    version: index + 1,
    baseId: null,
    format: "docx" as const,
  }));
function NewForm() {
  const data = useApplicationTemplates("new");
  return (
    <div className="grid min-w-0">
      <NewApplicationTemplates {...data} />
      <output>{JSON.stringify(data.options?.picks)}</output>
    </div>
  );
}
const picker = (name: string) => page.getByRole("combobox", { name, exact: true });

it.each([375, 960])("keeps the two release choices independent at %i px", async (width) => {
  await page.viewport(width, 820);
  using network = vi.mocked(requestDocument).mockImplementation(async (r) => {
    if (r.action === "imports")
      return {
        type: "imports",
        templates: choices(r.kind),
        items: [{ id: "draft", name: "Incomplete", format: "tex", revision: 1 }],
        selectedId: r.kind + "0",
      };
    return { type: "error", reason: "invalid" };
  });
  await using screen = await render(<NewForm />);
  await expect
    .element(picker("CV").getByText("Classic · Version 1 · DOCX", { exact: true }))
    .toBeVisible();
  await expect
    .element(picker("Cover letter").getByText("Classic · Version 1 · DOCX", { exact: true }))
    .toBeVisible();
  await picker("CV").click();
  await expect.element(page.getByText("Incomplete")).not.toBeInTheDocument();
  await page.getByRole("option", { name: /Modern/ }).click();
  await expect
    .element(picker("CV").getByText("Modern · Version 2 · DOCX", { exact: true }))
    .toBeVisible();
  await picker("Cover letter").click();
  await page.getByRole("option", { name: "No template" }).click();
  await expect.element(screen.getByText('{"cv":"cv1","cover":null}')).toBeVisible();
  expect(screen.container.scrollWidth).toBeLessThanOrEqual(width);
  expect(network.mock.calls.map(([r]) => r.action)).toEqual(["imports", "imports"]);
});
it("allows a new application with an empty library", async () => {
  using _network = vi
    .mocked(requestDocument)
    .mockResolvedValue({ type: "imports", templates: [], items: [] });
  await using screen = await render(<NewForm />);
  await expect.element(screen.getByText('{"cv":null,"cover":null}')).toBeVisible();
  await expect.element(picker("CV")).toBeDisabled();
});
it.each([375, 960])(
  "cancels a lossy switch and preserves custom text and hidden stations on confirmation at %i px",
  async (width) => {
    await page.viewport(width, 860);
    const fields = [
      { key: "experience", label: "Experience", entries: ["First", "Second"], hidden: [1] },
      { key: "text:Headline", label: "Headline", entries: ["Custom title"] },
      { key: "text:Extra", label: "Extra", entries: ["Personal paragraph"] },
    ];
    const templates = choices("cv");
    using network = vi.mocked(requestDocument).mockImplementation(async (r) => {
      if (r.action === "library")
        return {
          type: "library",
          library: {
            profile: { revision: 0, fields: [] },
            templates,
            document: { templateId: "cv0", revision: 3, fields },
          },
        };
      if (r.action === "imports") return { type: "imports", templates, items: [] };
      if (r.action === "open")
        return {
          type: "fields",
          fields: fields
            .slice(0, 2)
            .map((f) => ({ key: f.key, label: f.label, entries: ["Default"] })),
        };
      if (r.action === "save") return { type: "saved" };
      return { type: "error", reason: "invalid" };
    });
    const discardRef = { current: null as (() => void) | null };
    await using _screen = await render(
      <ApplicationDocuments discardRef={discardRef} applicationId="app" kind="cv" />,
    );
    const change = async () => {
      await picker("Template").click();
      await page.getByRole("option", { name: /Modern/ }).click();
      await expect
        .element(page.getByRole("alertdialog").getByRole("listitem"))
        .toHaveTextContent("Extra");
    };
    await change();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect
      .element(picker("Template").getByText("Classic · Version 1", { exact: true }))
      .toBeVisible();
    await expect.element(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(discardRef.current).toBeNull();
    await change();
    await page.getByRole("button", { name: "Switch template", exact: true }).click();
    await expect
      .element(picker("Template").getByText("Modern · Version 2", { exact: true }))
      .toBeVisible();
    expect(discardRef.current).toBeTypeOf("function");
    await page.getByRole("button", { name: "Reset from profile and application" }).click();
    await expect.element(page.getByRole("alertdialog", { name: "Unsaved changes" })).toBeVisible();
    await page.getByRole("button", { name: "Keep editing" }).click();
    expect(discardRef.current).toBeTypeOf("function");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect.element(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(discardRef.current).toBeNull();
    expect(network.mock.calls.map(([r]) => r).find((r) => r.action === "save")).toMatchObject({
      document: { templateId: "cv1", revision: 3, fields: fields.slice(0, 2) },
    });
    expect(
      network.mock.calls.some(([r]) => r.action === "analyze" || r.action === "shareDraft"),
    ).toBe(false);
  },
);

it("reviews letter text independently of a missing signature and previews a field transfer before accepting it", async () => {
  await page.viewport(375, 840);
  const target = { applicationId: "application", kind: "cover" as const };
  const draft = {
    templateId: "cover1",
    revision: 0,
    fields: [
      { key: "text:Letter", label: "Letter", entries: ["Original text"] },
      { key: "signature", label: "Signature", entries: [""] },
    ],
  };
  using documents = vi.mocked(requestDocument).mockImplementation(async (r) => {
    if (r.action === "library")
      return {
        type: "library",
        library: {
          profile: { revision: 0, fields: [] },
          document: null,
          templates: choices("cover"),
          initialDraft: draft,
        },
      };
    if (r.action === "imports") return { type: "imports", templates: choices("cover"), items: [] };
    return { type: "error", reason: "invalid" };
  });
  const result = {
    applicationId: target.applicationId,
    state: "review" as const,
    revision: 2,
    startedAt: null,
    body: "Generated text",
  };
  using requests = vi
    .mocked(requestLetter)
    .mockImplementation(async (r) =>
      r.action === "save"
        ? { ...result, state: "saved" as const, revision: 3, body: r.body }
        : result,
    );
  const discardRef = { current: null as (() => void) | null };
  await using screen = await render(<ApplicationDocuments discardRef={discardRef} {...target} />);
  const editor = page.getByRole("textbox", { name: "Cover letter draft" });
  await expect.element(editor).toHaveValue("Generated text");
  await expect.element(page.getByText("This template requires a signature.")).toBeVisible();
  expect(screen.container.scrollWidth).toBeLessThanOrEqual(375);
  await editor.fill("Reviewed text");
  expect(discardRef.current).toBeTypeOf("function");
  await page.getByRole("button", { name: "Save text" }).click();
  await page.getByRole("button", { name: "Apply to template" }).click();
  const dialog = page.getByRole("dialog", { name: "Apply to template" });
  await expect.element(dialog.getByText("Original text")).toBeVisible();
  await expect.element(dialog.getByText("Reviewed text")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(discardRef.current).toBeNull();
  await page.getByRole("button", { name: "Apply to template" }).click();
  await dialog.getByRole("button", { name: "Apply suggestion" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(discardRef.current).toBeTypeOf("function");
  expect(
    requests.mock.calls.some(
      ([r]) => r.action === "save" && r.revision === 2 && r.body === "Reviewed text",
    ),
  ).toBe(true);
  expect(documents.mock.calls.some(([r]) => r.action === "save")).toBe(false);
});

it.each([false, true])(
  "shares only on click and protects newer editor text (concurrent edit: %s)",
  async (stale) => {
    await page.viewport(565, 860);
    const fields = [
      { key: "text:Headline", label: "Headline", entries: ["Saved title"] },
      { key: "phone", label: "Phone", entries: ["Private"] },
    ];
    const templates = choices("cv");
    const current = { job: 1, profile: 0, cv: 3, cover: 0, posting: true };
    let shared = false;
    using network = vi.mocked(requestDocument).mockImplementation(async (r) => {
      if (r.action === "library")
        return {
          type: "library",
          library: {
            profile: { revision: 0, fields: [] },
            templates,
            document: { templateId: "cv0", revision: 3, fields },
          },
        };
      if (r.action === "imports") return { type: "imports", templates, items: [] };
      if (r.action === "chatContext")
        return {
          type: "chatContext",
          current,
          mode: "sent",
          receipt: { sentAt: 1000, sources: current },
          reviews: shared
            ? [
                {
                  kind: "cv",
                  shared: true,
                  proposal: {
                    id: "example",
                    templateId: "cv0",
                    revision: 3,
                    changes: [
                      {
                        key: "text:Headline",
                        index: 0,
                        label: "Headline",
                        original: "My title",
                        text: "Proposed title",
                      },
                    ],
                  },
                },
              ]
            : [],
        };
      if (r.action === "shareDraft") {
        shared = true;
        return { type: "saved" };
      }
      if (r.action === "reviewProposal") {
        shared = false;
        return { type: "saved" };
      }
      return { type: "error", reason: "invalid" };
    });
    await using _screen = await render(
      <ChatDocumentProvider>
        <ChatContextBanner applicationId="app" threadId="chat" messageCount={1} running={false} />
        <ApplicationDocuments applicationId="app" kind="cv" />
      </ChatDocumentProvider>,
    );
    const editor = page.getByRole("textbox", { name: "Headline" });
    await expect.element(editor).toHaveValue("Saved title");
    await editor.fill("My title");
    await page.getByRole("button", { name: "Application context" }).click();
    expect(shared).toBe(false);
    await page.getByRole("button", { name: /Share draft in this chat/ }).click();
    expect(network.mock.calls.find(([r]) => r.action === "shareDraft")?.[0]).toEqual({
      action: "shareDraft",
      applicationId: "app",
      threadId: "chat",
      kind: "cv",
      document: {
        templateId: "cv0",
        revision: 3,
        fields: [{ key: "text:Headline", label: "Headline", entries: ["My title"] }],
      },
    });
    if (stale) await editor.fill("Newer title");
    await page.getByRole("button", { name: "Review suggestion" }).click();
    const dialog = page.getByRole("dialog");
    await expect.element(dialog.getByText("My title")).toBeVisible();
    await expect.element(dialog.getByText("Proposed title")).toBeVisible();
    const accept = dialog.getByRole("button", { name: "Apply suggestion" });
    if (stale) {
      await expect.element(accept).toBeDisabled();
      await dialog.getByRole("button", { name: "Discard suggestion" }).click();
      await expect.element(editor).toHaveValue("Newer title");
    } else {
      await accept.click();
      await expect.element(editor).toHaveValue("Proposed title");
      await page.getByRole("button", { name: "Undo suggestion" }).click();
      await expect.element(editor).toHaveValue("My title");
    }
    expect(network.mock.calls.some(([r]) => r.action === "save")).toBe(false);
  },
);
