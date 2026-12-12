import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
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
  const work = { key: "experience", label: "Position", entries: ["Studio"] };
  await using _screen = await render(
    <SidebarProvider>
      <ProfileEditor profile={{ revision: 1, fields: [work] }} onSave={onSave} onClose={vi.fn()} />
    </SidebarProvider>,
  );
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const name = page.getByRole("textbox", { name: "Full name" });
  await expect.element(button("Save profile")).toBeDisabled();
  await name.fill("Alex Example");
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
    { key: "skills", label: "Skills", entries: ["Design"] },
  ]);
});
