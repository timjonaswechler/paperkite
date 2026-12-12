import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { SidebarMenu, SidebarProvider } from "../components/ui/sidebar";
import { SidebarProfileMenu } from "./SidebarProfileMenu";

it("keeps a thumbnail across remounts and restores initials when the photo is removed", async () => {
  const ui = (
    <SidebarProvider>
      <SidebarMenu>
        <SidebarProfileMenu onSettings={vi.fn()} onUsage={vi.fn()} />
      </SidebarMenu>
    </SidebarProvider>
  );
  await using screen = await render(ui);
  const trigger = screen.getByRole("button");
  const edit = async () => {
    await trigger.click();
    await page.getByRole("menuitem", { name: "Edit profile" }).click();
  };
  await edit();
  await page.getByLabelText("Name").fill("Ada Lovelace");
  const canvas = document.createElement("canvas");
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  await userEvent.upload(input, new File([blob!], "photo.png", { type: "image/png" }));
  await expect.element(page.getByRole("button", { name: "Remove photo" })).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  await screen.rerender(<div />);
  await screen.rerender(ui);
  await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
  expect(screen.container.querySelector("img")?.src).toMatch(/^data:image\/jpeg;base64,/);
  await edit();
  await page.getByRole("button", { name: "Remove photo" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect.element(screen.getByText("AL")).toBeVisible();
  expect(screen.container.querySelector("img")).toBeNull();
});
