import "~/index.css";
import type { Library } from "@paperkite/contracts/documents";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { searchSettings } from "../../components/settings/settingsSearch";
import { requestDocument } from "./documentApi";
import { ProfileSettingsPanel } from "./ProfileSettingsPanel";

vi.mock(import("./documentApi"), () => ({ requestDocument: vi.fn() }));

it("edits imported profile entries without an application and preserves a newer revision", async () => {
  await page.viewport(1280, 900);
  let profile: Library["profile"] = {
    revision: 3,
    fields: [{ key: "experience", label: "Role", entries: ["Studio"] }],
  };
  using _network = vi.mocked(requestDocument).mockImplementation(async (body) => {
    if (body.action === "imports") return { type: "imports", items: [] };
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
  for (const query of ["Import CV", "CV", "Work experience", "Education", "My profile Skills"]) {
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
  await expect.element(work).toHaveValue("Newer");
});
