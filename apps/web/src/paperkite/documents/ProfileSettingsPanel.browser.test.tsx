import "~/index.css";
import type { Library } from "@paperkite/contracts/documents";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { AppRouteModal, AppRouteModalClose } from "../../components/AppRouteModal";
import { searchSettings } from "../../components/settings/settingsSearch";
import { requestDocument } from "./documentApi";
import { ProfileSettingsPanel } from "./ProfileSettingsPanel";

vi.mock("../../components/chat/GlobalVoiceInputIndicator", () => ({
  GlobalVoiceInputIndicator: () => null,
}));
vi.mock(import("./documentApi"), () => ({ requestDocument: vi.fn() }));

it("edits imported profile entries without an application and preserves a newer revision", async () => {
  await page.viewport(1280, 900);
  let profile: Library["profile"] = {
    revision: 3,
    fields: [{ key: "experience", label: "Role", entries: ["Studio"] }],
  };
  using _network = vi.mocked(requestDocument).mockImplementation(async (body) => {
    if (body.action === "library" && body.applicationId === null)
      return { type: "library", library: { profile, templates: [], document: null } };
    if (body.action === "profile" && body.profile.revision === profile.revision) {
      profile = { fields: body.profile.fields, revision: profile.revision + 1 };
      return { type: "saved" };
    }
    return { type: "error", reason: "conflict" };
  });
  await using _screen = await render(<ProfileSettingsPanel />, { router: "/settings/profile" });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const work = page.getByRole("textbox", { name: "Work experience 1" });
  const save = button("Save profile");
  const edit = button("Edit · Work experience 1");
  const changeWork = async (value: string) => {
    await edit.click();
    await work.fill(value);
    await button("Apply").click();
  };
  await expect.element(page.getByText("Studio", { exact: true })).toBeVisible();
  for (const query of [
    "CV",
    "Signature",
    "Postal code",
    "Work experience",
    "Education",
    "My profile Skills",
  ]) {
    const target = searchSettings(query).find(({ to }) => to === "/settings/profile");
    expect(target, query).toBeDefined();
    expect(document.getElementById(target!.id)).toBeInstanceOf(HTMLElement);
  }
  await changeWork("Temporary edit");
  await button("Discard").click();
  await expect.element(page.getByText("Studio", { exact: true })).toBeVisible();
  await expect.element(save).toBeDisabled();
  for (const employer of ["Agency", "Publisher"]) {
    await changeWork(employer);
    await save.click();
    await expect.element(page.getByRole("status")).toHaveTextContent("Saved");
    expect(profile.fields[0]?.entries).toEqual([employer]);
  }

  profile = { revision: 6, fields: [{ key: "experience", label: "Role", entries: ["Newer"] }] };
  await changeWork("Local edit");
  await save.click();
  await expect.element(page.getByRole("alert")).toBeVisible();
  await expect.element(page.getByText("Local edit", { exact: true })).toBeVisible();
  await button("Reload").click();
  await button("Keep editing").click();
  await expect.element(page.getByText("Local edit", { exact: true })).toBeVisible();
  await button("Reload").click();
  await button("Discard changes").click();
  await expect.element(page.getByText("Newer", { exact: true })).toBeVisible();
});

it("organizes CV entries in a narrow profile and saves only the applied changes in profile order", async () => {
  await page.viewport(390, 844);
  const position = { id: "11111111-2222-4333-8444-555555555555", text: "Studio", note: "Team 8" };
  let profile: Library["profile"] = {
    revision: 1,
    fields: [
      { key: "experience", label: "Roles", entries: ["Studio", position] },
      { key: "education", label: "Training", entries: ["College"] },
    ],
  };
  using _network = vi.mocked(requestDocument).mockImplementation(async (body) => {
    if (body.action === "library")
      return { type: "library", library: { profile, templates: [], document: null } };
    if (body.action === "profile") profile = body.profile;
    return { type: "saved" };
  });
  await using _screen = await render(<ProfileSettingsPanel />, { router: "/settings/profile" });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const save = button("Save profile");
  const search = page.getByRole("searchbox", { name: "Search CV entries" });
  const first = button("Edit · Work experience 1");
  const second = button("Edit · Work experience 2");
  await expect.element(first).toBeVisible();
  expect(second.element().getBoundingClientRect().right).toBeLessThanOrEqual(390);
  await search.fill("Team 8");
  await expect.element(second).toBeVisible();
  await expect.element(first).not.toBeInTheDocument();
  await expect.element(button("Move up · Work experience 2")).not.toBeInTheDocument();
  await second.click();
  const work = page.getByRole("textbox", { name: "Work experience 2", exact: true });
  await work.fill("Lost draft");
  await button("Cancel").click();
  await expect.element(save).toBeDisabled();
  await second.click();
  await expect.element(work).toHaveValue("Studio");
  await work.fill("Studio West");
  await button("Apply").click();
  await button("Clear filters").click();
  await button("Move up · Work experience 2").click();
  await button("CV section").click();
  await page.getByRole("menuitemradio", { name: "Skills" }).click();
  await expect.element(first).not.toBeInTheDocument();
  await button("Add entry").click();
  await page.getByRole("textbox", { name: "Skills 1", exact: true }).fill("Editing");
  await button("Apply").click();
  await button("Clear filters").click();
  await button("Sort and filter · CV").click();
  await page.getByRole("menuitemradio", { name: "Name" }).click();
  await expect.element(button("Move down · Work experience 1")).not.toBeInTheDocument();
  await button("Remove entry · Education 1").click();
  await save.click();
  await expect.element(page.getByRole("status")).toHaveTextContent("Saved");
  expect(profile.fields.map((field) => field.entries)).toEqual([
    [{ ...position, text: "Studio West" }, "Studio"],
    [],
    [{ id: expect.any(String), text: "Editing", note: "" }],
  ]);
});

it.each(["save", "discard"])(
  "guards the settings modal and completes navigation after %s",
  async (action) => {
    await page.viewport(1280, 900);
    using _network = vi.mocked(requestDocument).mockImplementation(async (body) => {
      if (body.action === "library")
        return {
          type: "library",
          library: { profile: { revision: 0, fields: [] }, templates: [], document: null },
        };
      return { type: "saved" };
    });
    await using screen = await render(
      <AppRouteModal label="Settings">
        <AppRouteModalClose />
        <ProfileSettingsPanel />
      </AppRouteModal>,
      { router: "/settings/profile" },
    );
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const name = page.getByRole("textbox", { name: "Full name" });
    await button("Edit").click();
    await name.fill("Discarded");
    await button("Cancel").click();
    await expect.element(button("Save profile")).toBeDisabled();
    await button("Edit").click();
    await expect.element(name).toHaveValue("");
    await name.fill("Alex Example");
    await button("Apply").click();
    await button("Close").click();
    const warning = page.getByRole("alertdialog");
    await expect.element(warning).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(warning).not.toBeInTheDocument();
    await expect.element(page.getByText("Alex Example", { exact: true })).toBeVisible();
    const router = screen.router!;
    void router.navigate({
      to: action === "save" ? "/settings/document-templates" : "/settings/attachments",
    });
    await button("Keep editing").click();
    await expect.element(warning).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/settings/profile");
    await expect.element(page.getByText("Alex Example", { exact: true })).toBeVisible();
    if (action === "save") {
      await button("Save profile").click();
      await expect.element(button("Save profile")).toBeDisabled();
    }
    await userEvent.keyboard("{Escape}");
    if (action === "discard") await button("Discard changes").click();
    await expect.element(page.getByRole("dialog", { name: "Settings" })).not.toBeInTheDocument();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/"));
    await expect.element(warning).not.toBeInTheDocument();
  },
);

it("reports an applied signature as saved only after saving the profile", async () => {
  using _network = vi.mocked(requestDocument).mockImplementation(async (body) => {
    if (body.action === "library")
      return {
        type: "library",
        library: { profile: { revision: 1, fields: [] }, templates: [], document: null },
      };
    return { type: "saved" };
  });
  await using _screen = await render(<ProfileSettingsPanel />, { router: "/settings/profile" });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Add signature").click();
  await page.getByRole("dialog").getByRole("button", { name: "Add signature" }).click();
  const canvas = document.createElement("canvas");
  canvas.getContext("2d")!.fillRect(10, 10, 120, 12);
  const png = await new Promise<Blob>((resolve) => canvas.toBlob((blob) => resolve(blob!)));
  const upload = document.querySelector<HTMLInputElement>('input[accept="image/png,image/jpeg"]')!;
  const data = new DataTransfer();
  data.items.add(new File([png], "test.png", { type: "image/png" }));
  upload.files = data.files;
  upload.dispatchEvent(new Event("change", { bubbles: true }));
  await button("Use signature").click();
  await button("Apply").click();
  await expect.element(button("Change")).toBeVisible();
  await expect.element(page.getByText("Signature saved")).not.toBeInTheDocument();
  await button("Save profile").click();
  await expect.element(page.getByText("Signature saved")).toBeVisible();
});
