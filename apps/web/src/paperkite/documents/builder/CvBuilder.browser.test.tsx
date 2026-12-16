import "~/index.css";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../../test/render";
import { CvBuilder } from "./CvBuilder";

const button = (name: string) => page.getByRole("button", { name, exact: true });
const checkbox = (name: string) => page.getByRole("checkbox", { name, exact: true });
const portal = "Im Kundenportal verkürzte ich die Anmeldung von fünf auf drei Schritte.";

it("keeps the paragraph, checklist, template and printable copy in sync", async () => {
  await page.viewport(1320, 900);
  await using _screen = await render(<CvBuilder />);
  const sentence = button(portal);
  expect(sentence.element().closest("p")?.textContent).toContain("Supportteam. " + portal);
  await button("Choose sentences · Nordlicht").click();
  await checkbox(portal).click();
  await button("Show text · Nordlicht").click();
  await expect.element(sentence).not.toBeInTheDocument();
  await button("Project focus").click();
  await expect.element(sentence).toBeVisible();
  await button("Compact").click();
  await expect.element(sentence).not.toBeInTheDocument();
  await button("Undo").click();
  await expect.element(sentence).toBeVisible();
  await sentence.click();
  const input = page.getByRole("textbox", { name: "Sentence for this application" });
  await expect.element(input).toHaveFocus();
  await input.fill("Temporary");
  await userEvent.keyboard("{Escape}");
  await expect.element(sentence).toHaveFocus();
  await sentence.click();
  await input.fill("Mein neuer Satz.");
  await button("Apply").click();
  await button("Preview").click();
  const visible = page.getByRole("main").getByRole("article");
  const print = document.querySelector("[data-example-print] article");
  expect(visible.element().textContent).toBe(print?.textContent);
  expect(visible.element().textContent).toContain("Supportteam. Mein neuer Satz.");
  expect(visible.element().querySelector("button, [role=checkbox]")).toBeNull();
  await button("Edit").click();
  await button("Mein neuer Satz.").click();
  await button("Use profile text").click();
  await button("Apply").click();
  await expect.element(sentence).toBeVisible();
});

it("keeps the mobile controls reachable and remembers order and visibility in both views", async () => {
  await page.viewport(320, 800);
  await using _screen = await render(<CvBuilder />);
  const list = button("Choose sentences · Nordlicht");
  expect(list.element().getBoundingClientRect().right).toBeLessThanOrEqual(320);
  await button("Move down · Nordlicht").click();
  const above = () =>
    checkbox("Nordlicht").element().getBoundingClientRect().top <
    checkbox("Studio Hafen").element().getBoundingClientRect().top;
  expect(above()).toBe(false);
  await button("Project focus").click();
  expect(above()).toBe(true);
  await button("Compact").click();
  expect(above()).toBe(false);
  await checkbox("Nordlicht").click();
  await button("Preview").click();
  expect(page.getByRole("main").getByRole("article").element().textContent).not.toContain(
    "Kundenportal",
  );
  await button("Edit").click();
  await expect.element(checkbox("Nordlicht")).not.toBeChecked();
  await button("Project focus").click();
  await expect.element(checkbox("Kundenportal")).toBeChecked();
  await expect.element(checkbox("Nordlicht")).not.toBeChecked();
  await button("Reset example").click();
  await expect.element(button(portal)).toBeVisible();
});
