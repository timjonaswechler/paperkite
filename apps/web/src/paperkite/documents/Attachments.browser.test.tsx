import "~/index.css";
import type { LibraryAttachment, SelectedAttachment } from "@paperkite/contracts/attachments";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { requestAttachment } from "./attachmentApi";
import { ApplicationAttachments } from "./Attachments";
import { AttachmentSettingsPanel } from "./AttachmentLibrary";

vi.mock(import("./attachmentApi"), () => ({ requestAttachment: vi.fn() }));
vi.mock("./Controls", () => ({ Pdf: ({ filename }: { filename: string }) => <p>{filename}</p> }));

const button = (name: string) => page.getByRole("button", { name, exact: true });
const document: LibraryAttachment = {
  category: "employment",
  usageCount: 0,
  metadataRevision: 2,
  id: "test",
  applicationId: null,
  name: "Reference.pdf",
  format: "pdf",
  size: 2020,
  pageCount: 4,
};

it("selects a library file, checks page ranges and saves them only for this application", async () => {
  await page.viewport(390, 844);
  let revision = 0;
  let selection: SelectedAttachment[] = [];
  using network = vi.mocked(requestAttachment).mockImplementation(async (body) => {
    if (body.action === "list") return { type: "state", revision, selection, library: [document] };
    if (body.action === "read") return { type: "file", data: "JVBERi0=" };
    if (body.action === "add" || body.action === "pages") {
      selection = [{ ...document, pages: body.action === "pages" ? body.pages : "" }];
      revision++;
      return { type: "saved" };
    }
    return { type: "error", reason: "conflict" };
  });
  await using _screen = await render(<ApplicationAttachments applicationId="first" />);
  await expect
    .element(page.getByText("Paperkite stores files on this server.", { exact: false }))
    .toBeVisible();
  await expect.element(page.getByText("No attachments selected yet.")).toBeVisible();
  await button("Choose from library").click();
  await button("Add").click();
  await expect.element(button("Added")).toBeDisabled();
  await button("Done").click();
  const preview = button("Preview and select pages");
  await expect.element(preview).toBeVisible();
  expect(preview.element().getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
  await preview.click();
  const pages = page.getByRole("textbox", { name: "PDF pages" });
  await pages.fill("3,1-3");
  await expect.element(button("Save page selection")).toBeDisabled();
  await pages.fill("3,1-2");
  await button("Preview selection").click();
  await expect.element(page.getByText("Reference-selection.pdf")).toBeVisible();
  expect(network).toHaveBeenCalledWith(
    { action: "read", id: "test", applicationId: null, pages: "3,1-2" },
    expect.any(AbortSignal),
  );
  await button("Save page selection").click();
  await expect.element(page.getByText(/Library · Selected pages · 3,1-2/)).toBeVisible();
  expect(network).toHaveBeenCalledWith({
    action: "pages",
    applicationId: "first",
    revision: 1,
    id: "test",
    pages: "3,1-2",
  });
});

it("opens the attachment library and handles a file that became used after loading", async () => {
  await page.viewport(1024, 800);
  using network = vi
    .mocked(requestAttachment)
    .mockImplementation(async (body) =>
      body.action === "list"
        ? { type: "state", revision: 0, selection: [], library: [document] }
        : { type: "error", reason: "inUse" },
    );
  await using _screen = await render(<AttachmentSettingsPanel />, {
    router: "/settings/attachments",
  });
  await expect
    .element(page.getByText("Anyone with access to this Paperkite server", { exact: false }))
    .toBeVisible();
  await expect.element(page.getByText(document.name)).toBeVisible();
  expect(network).toHaveBeenCalledWith(
    { action: "list", applicationId: null },
    expect.any(AbortSignal),
  );
  await page.getByRole("listitem").getByRole("button", { name: "Delete file" }).click();
  await button("Cancel").click();
  await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
  expect(network).not.toHaveBeenCalledWith({ action: "delete", id: "test", revision: 2 });
  await page.getByRole("listitem").getByRole("button", { name: "Delete file" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete file" }).click();
  await expect
    .element(
      page
        .getByRole("alert")
        .getByText("Remove this file from all applications before deleting it.", { exact: true }),
    )
    .toBeVisible();
  await expect.element(page.getByText(document.name)).toBeVisible();
});

it("filters and edits library metadata without reading originals", async () => {
  await page.viewport(1040, 800);
  let library: LibraryAttachment[] = [
    document,
    { ...document, name: "Degree.pdf", id: "degree", category: "education", usageCount: 1 },
  ];
  using network = vi.mocked(requestAttachment).mockImplementation(async (body) => {
    if (body.action === "list") return { type: "state", revision: 0, library, selection: [] };
    if (body.action === "upload") return { type: "saved" };
    if (body.action === "edit") {
      library = library.map((file) =>
        file.id === body.id ? { ...file, name: body.name, category: body.category } : file,
      );
      return { type: "saved" };
    }
    return { type: "error", reason: "storage" };
  });
  await using _screen = await render(<AttachmentSettingsPanel />, {
    router: "/settings/attachments",
  });
  const search = page.getByRole("searchbox", { name: "Search files" });
  await search.fill("Degree");
  await expect.element(page.getByText("Degree.pdf")).toBeVisible();
  await expect.element(page.getByText(document.name)).not.toBeInTheDocument();
  await search.fill("");
  await expect.element(page.getByText("Degree.pdf")).toBeVisible();
  await expect
    .element(
      page
        .getByRole("listitem")
        .filter({ hasText: "Degree.pdf" })
        .getByRole("button", { name: "Delete file" }),
    )
    .toBeDisabled();
  await button("Sort and filter · Application attachments").click();
  await page.getByRole("menuitemradio", { name: "Most used" }).click();
  await expect.element(page.getByRole("listitem").first().getByText("Degree.pdf")).toBeVisible();
  await button("Category").click();
  await page.getByRole("menuitemradio", { name: "Employment references" }).click();
  await expect.element(page.getByText("Degree.pdf")).not.toBeInTheDocument();
  const dataTransfer = new DataTransfer();
  for (const name of ["Role.pdf", "Job.png"]) dataTransfer.items.add(new File([name], name));
  const drop = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer });
  page.getByRole("heading", { name: "Attachment library" }).element().dispatchEvent(drop);
  expect(drop.defaultPrevented).toBe(true);
  await vi.waitFor(() =>
    expect(network.mock.calls.map(([r]) => r).filter((r) => r.action === "upload")).toMatchObject([
      { name: "Role.pdf", category: "employment", applicationId: null },
      { name: "Job.png", category: "employment", applicationId: null },
    ]),
  );
  await expect.element(button("Choose files")).toBeEnabled();
  await search.fill("unrelated");
  await expect.element(page.getByText("No matching files")).toBeVisible();
  await button("Clear filters").click();
  await page
    .getByRole("listitem")
    .filter({ hasText: document.name })
    .getByRole("button", { name: "Edit attachment" })
    .click();
  const name = page.getByRole("textbox", { name: "File name" });
  await name.fill("../bad");
  await expect.element(button("Save changes")).toBeDisabled();
  await name.fill("New reference");
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("alertdialog")).toBeVisible();
  await button("Keep editing").click();
  await expect.element(name).toHaveValue("New reference");
  await page.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: "Certificates" }).click();
  await button("Save changes").click();
  await expect.element(page.getByText("New reference.pdf")).toBeVisible();
  expect(network).toHaveBeenCalledWith({
    action: "edit",
    id: "test",
    name: "New reference.pdf",
    category: "certificate",
    revision: 2,
  });
  expect(network.mock.calls.some(([request]) => request.action === "read")).toBe(false);
});
