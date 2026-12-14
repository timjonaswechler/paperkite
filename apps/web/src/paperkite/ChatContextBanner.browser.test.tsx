import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { ChatContextBanner } from "./ChatContextBanner";
import { requestDocument } from "./documents/documentApi";
vi.mock(import("./documents/documentApi"), () => ({ requestDocument: vi.fn() }));

it.each([375, 565, 900])(
  "keeps the previous receipt when disabling or updating context at %i px",
  async (width) => {
    await page.viewport(width, 800);
    const current = { job: 1, profile: 2, cv: 4, cover: 0, posting: true };
    let mode: "off" | "sent" | "next" = "sent";
    using api = vi.mocked(requestDocument).mockImplementation(async (r) => {
      if (r.action !== "chatContext" || r.threadId !== "thread-a" || r.applicationId !== "app-a")
        throw Error("wrong target");
      if (r.mode !== "read") mode = r.mode === "cancel" ? "sent" : r.mode;
      return {
        type: "chatContext",
        current,
        mode,
        receipt: { sentAt: 10000, sources: { ...current, cv: 3 } },
      };
    });
    await using screen = await render(
      <ChatContextBanner
        applicationId="app-a"
        threadId="thread-a"
        title="Nordlicht Global Investments · Working Student – Revenue & Expenses (f/m/d)"
        messageCount={2}
        running={false}
      />,
    );
    const banner = page.getByRole("button", { name: "Application context" });
    await expect.element(banner).toHaveAttribute("aria-expanded", "false");
    await banner.click();
    await expect.element(banner).toHaveAttribute("aria-expanded", "true");
    const toggle = page.getByRole("switch");
    await expect.element(page.getByText("Version 3")).toBeVisible();
    await expect.element(page.getByText("Version 4")).toBeVisible();
    const details = page.getByRole("region", { name: "Application context" }).element();
    expect(details.scrollHeight).toBeLessThanOrEqual(details.clientHeight);
    expect(details.scrollWidth).toBeLessThanOrEqual(details.clientWidth);
    await page.getByRole("button", { name: "Update with next message" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await toggle.click();
    await expect.element(toggle).not.toBeChecked();
    await expect.element(page.getByText(/No new application data/)).toBeVisible();
    await expect.element(page.getByText("Version 3")).toBeVisible();
    expect(screen.container.scrollWidth).toBeLessThanOrEqual(width);
    expect(
      api.mock.calls
        .map(([r]) => (r.action === "chatContext" ? r.mode : null))
        .filter((m) => m !== "read"),
    ).toEqual(["next", "cancel", "off"]);
  },
);
