import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { SidebarProvider } from "../../components/ui/sidebar";
import { ProfileEditor } from "./ProfileEditor";

vi.mock(import("./Controls"), async (original) => ({
  ...(await original()),
  useDocumentActions: () => ({
    busy: false,
    error: "",
    setError: vi.fn(),
    run: async () => ({ type: "saved" as const }),
  }),
}));

it("keeps edits across profile sections without adding unused fields to the profile", async () => {
  await page.viewport(1280, 900);
  const onSave = vi.fn();
  const onClose = vi.fn();
  const work = { key: "experience", label: "Position", entries: ["Studio"] };
  await using _screen = await render(
    <SidebarProvider>
      <ProfileEditor profile={{ revision: 1, fields: [work] }} onSave={onSave} onClose={onClose} />
    </SidebarProvider>,
  );
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const name = page.getByRole("textbox", { name: "Full name" });
  await expect.element(button("Save profile")).toBeDisabled();
  await name.fill("Alex Example");
  await userEvent.keyboard("{Escape}");
  const warning = page.getByRole("alertdialog");
  await expect.element(warning).toBeVisible();
  await button("Keep editing").click();
  await expect.element(warning).not.toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  await expect.element(name).toHaveValue("Alex Example");
  await button("Skills").click();
  await button("Add entry").click();
  const entry = page.getByRole("textbox", { name: "Skills 1" });
  await expect.element(entry).toHaveFocus();
  await entry.fill("Design");
  await button("Personal details").click();
  await expect.element(name).toHaveValue("Alex Example");
  await button("Save profile").click();
  expect(onSave).toHaveBeenCalledExactlyOnceWith([
    work,
    { key: "name", label: "Full name", entries: ["Alex Example"] },
    {
      key: "skills",
      label: "Skills",
      entries: [{ id: expect.any(String), text: "Design", note: "" }],
    },
  ]);
});

it("moves and clears background notes with their own entry even when two labels match", async () => {
  await page.viewport(1280, 900);
  const onSave = vi.fn();
  const first = {
    id: "11111111-2222-4333-8444-555555555555",
    text: "Studio",
    note: "Übersee\nTeam 5",
  };
  const second = { id: "12222222-2222-4333-8444-555555555556", text: "Studio", note: "Team 8" };
  const field = { key: "experience", label: "Roles", entries: [first, second] };
  await using _screen = await render(
    <SidebarProvider>
      <ProfileEditor profile={{ revision: 1, fields: [field] }} onSave={onSave} onClose={vi.fn()} />
    </SidebarProvider>,
  );
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const input = (name: string) => page.getByRole("textbox", { name, exact: true });
  await button("Work experience").click();
  await button("Move down · Work experience 1").click();
  await expect.element(input("Background notes · Work experience 2")).toHaveValue(first.note);
  await input("Work experience 2").fill("Studio West");
  await input("Background notes · Work experience 1").fill("");
  await button("Skills").click();
  await button("Work experience").click();
  await expect.element(page.getByText("Unsaved changes")).toBeVisible();
  expect(onSave).not.toHaveBeenCalled();
  await button("Save profile").click();
  expect(onSave).toHaveBeenCalledExactlyOnceWith([
    {
      ...field,
      entries: [
        { ...second, note: "" },
        { ...first, text: "Studio West" },
      ],
    },
  ]);
});

it("only discards a profile draft when leaving is confirmed", async () => {
  const onClose = vi.fn();
  const onSave = vi.fn();
  await using _screen = await render(
    <SidebarProvider>
      <ProfileEditor profile={{ revision: 0, fields: [] }} onClose={onClose} onSave={onSave} />
    </SidebarProvider>,
  );
  await page.getByRole("textbox", { name: "Full name" }).fill("Alex Example");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Discard changes" }).click();
  expect(onClose).toHaveBeenCalledOnce();
  expect(onSave).not.toHaveBeenCalled();
});

it("preserves multiline addresses and postal zeroes across both input modes", async () => {
  const onSave = vi.fn();
  const address = { key: "address", label: "Address", entries: ["c/o Büro\n  Talweg 5\nBern\n"] };
  await using _screen = await render(
    <SidebarProvider>
      <ProfileEditor
        profile={{ revision: 2, fields: [address] }}
        onClose={vi.fn()}
        onSave={onSave}
      />
    </SidebarProvider>,
  );
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByRole("textbox", { name, exact: true });
  await expect.element(field("Applicant address")).toHaveValue(address.entries[0]);
  await button("Fields").click();
  await field("Street").fill("Talweg");
  await field("House number").fill("5a");
  await field("Postal code").fill("01067");
  await field("City").fill("Dresden");
  await button("Free text").click();
  await expect.element(field("Applicant address")).toHaveValue(address.entries[0]);
  await button("Fields").click();
  await expect.element(field("Postal code")).toHaveValue("01067");
  await button("Save profile").click();
  expect(onSave).toHaveBeenCalledWith(
    expect.arrayContaining([
      { ...address, structured: true },
      expect.objectContaining({ key: "postalCode", entries: ["01067"] }),
    ]),
  );
});

it("checks a signature before adopting it and supports removing it without changing unrelated fields", async () => {
  const onSave = vi.fn();
  const name = { key: "name", label: "Name", entries: ["Test"] };
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  ctx.fillRect(10, 10, 120, 12);
  const png = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!)));
  await using _screen = await render(
    <SidebarProvider>
      <ProfileEditor
        initialSection="signature"
        profile={{ revision: 1, fields: [name] }}
        onClose={vi.fn()}
        onSave={onSave}
      />
    </SidebarProvider>,
  );
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Add signature").click();
  const upload = document.querySelector<HTMLInputElement>('input[accept="image/png,image/jpeg"]')!;
  const choose = (file: File) => {
    const data = new DataTransfer();
    data.items.add(file);
    upload.files = data.files;
    upload.dispatchEvent(new Event("change", { bubbles: true }));
  };
  choose(new File(["invalid"], "bad.png", { type: "image/png" }));
  await expect.element(page.getByRole("alert")).toBeVisible();
  await expect.element(button("Use signature")).toBeDisabled();
  choose(new File([png], "test.png", { type: "image/png" }));
  await expect.element(page.getByRole("img", { name: "Signature" })).toBeVisible();
  await button("Use signature").click();
  await button("Save profile").click();
  expect(onSave).toHaveBeenCalledWith([
    name,
    expect.objectContaining({
      key: "signature",
      signature: expect.stringMatching(/^iVBOR/),
      entries: [""],
    }),
  ]);
  await button("Remove signature").click();
  await expect.element(button("Save profile")).toBeDisabled();
});
