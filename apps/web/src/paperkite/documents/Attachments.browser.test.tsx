import "~/index.css";
import type { Attachment, SelectedAttachment } from "@paperkite/contracts/attachments";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { requestAttachment } from "./attachmentApi";
import { ApplicationAttachments, ProfileAttachments } from "./Attachments";

vi.mock(import("./attachmentApi"), () => ({ requestAttachment: vi.fn() }));
vi.mock("./Controls", () => ({ Pdf: ({ filename }: { filename: string }) => <p>{filename}</p> }));

const button = (name: string) => page.getByRole("button", { name, exact: true });
const document: Attachment = {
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

it("loads profile files on demand and confirms deletion before reporting an in-use original", async () => {
  await page.viewport(1024, 800);
  using network = vi
    .mocked(requestAttachment)
    .mockImplementation(async (body) =>
      body.action === "list"
        ? { type: "state", revision: 0, selection: [], library: [document] }
        : { type: "error", reason: "inUse" },
    );
  await using _screen = await render(<ProfileAttachments />);
  expect(network).not.toHaveBeenCalled();
  await button("Manage attachments").click();
  await page.getByRole("listitem").getByRole("button", { name: "Delete file" }).click();
  await button("Cancel").click();
  await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
  expect(network).not.toHaveBeenCalledWith({ action: "delete", id: "test" });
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
