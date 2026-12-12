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
    if (body.action === "imports") return { type: "imports", templates: [], items: [] };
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
  await expect.element(work).toHaveValue("Studio");
  for (const query of [
    "Attachment library",
    "Import CV",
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
  await work.fill("Temporary edit");
  await button("Discard").click();
  await expect.element(work).toHaveValue("Studio");
  await expect.element(save).toBeDisabled();
  for (const employer of ["Agency", "Publisher"]) {
    await work.fill(employer);
    await save.click();
    await expect.element(page.getByRole("status")).toHaveTextContent("Saved");
    expect(profile.fields[0]?.entries).toEqual([employer]);
  }

  profile = { revision: 6, fields: [{ key: "experience", label: "Role", entries: ["Newer"] }] };
  await work.fill("Local edit");
  await save.click();
  await expect.element(page.getByRole("alert")).toBeVisible();
  await expect.element(work).toHaveValue("Local edit");
  await button("Reload").click();
  await button("Keep editing").click();
  await expect.element(work).toHaveValue("Local edit");
  await button("Reload").click();
  await button("Discard changes").click();
  await expect.element(work).toHaveValue("Newer");
});

it.each(["save", "discard"])(
  "guards the settings modal and completes navigation after %s",
  async (action) => {
    await page.viewport(1280, 900);
    using _network = vi.mocked(requestDocument).mockImplementation(async (body) => {
      if (body.action === "imports") return { type: "imports", templates: [], items: [] };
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
    await name.fill("Alex Example");
    await button("Close").click();
    const warning = page.getByRole("alertdialog");
    await expect.element(warning).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(warning).not.toBeInTheDocument();
    await expect.element(name).toHaveValue("Alex Example");
    const router = screen.router!;
    void router.navigate({ to: "/settings/general" });
    await button("Keep editing").click();
    await expect.element(warning).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/settings/profile");
    await expect.element(name).toHaveValue("Alex Example");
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
