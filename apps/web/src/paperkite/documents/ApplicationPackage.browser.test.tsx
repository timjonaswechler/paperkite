import "~/index.css";
import type { PackagePlan, PackageSource } from "@paperkite/contracts/packages";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import ApplicationPackage from "./ApplicationPackage";
import { requestPackage } from "./packageApi";

vi.mock(import("./packageApi"), () => ({ requestPackage: vi.fn() }));

const button = (name: string) => page.getByRole("button", { name, exact: true });
const input = (name: string) => page.getByRole("textbox", { name, exact: true });
const report: PackageSource = {
  key: "aaaaaaaa-1111-1111-1111-111111111111",
  name: "Reference.pdf",
  version: "hash:3,2",
  pages: "3,2",
  size: 156000,
  pageCount: 4,
  format: "pdf",
};
const sources: PackageSource[] = [
  { ...report, key: "cv", version: "2", pages: "", name: "cv", pageCount: null, size: null },
  report,
  { ...report, key: "bbbbbbbb-1111-1111-1111-111111111111", name: "Other.pdf" },
];

it("organizes separate portal uploads, keeps explicit pages and shows an infeasible budget without replacing the earlier result", async () => {
  await page.viewport(390, 844);
  const previous: PackagePlan = {
    outputs: [{ name: "Earlier", maxBytes: null, parts: [{ key: "cv", version: "1", pages: "" }] }],
    compact: false,
    maxBytes: null,
  };
  const state = {
    type: "state" as const,
    sources,
    more: false,
    history: [
      {
        id: "old",
        created: 1,
        plan: previous,
        sources: [{ ...sources[0]!, version: "1" }],
        files: [{ bytes: 100, initial: 100, count: 1, dpi: 0 }],
      },
    ],
  };
  using network = vi.mocked(requestPackage).mockImplementation(async (body) =>
    body.action === "list"
      ? state
      : body.action === "build"
        ? {
            type: "oversize",
            files: body.plan.outputs.map(() => ({
              count: 1,
              initial: 250000,
              bytes: 180000,
              dpi: 72,
            })),
          }
        : { type: "error", reason: "storage" },
  );
  await using _screen = await render(<ApplicationPackage applicationId="portal" />);
  await button("Group attachments").click();
  await page.getByRole("button", { name: /Application attachments\.pdf/ }).click();
  await input("PDF filename").fill("CV");
  await expect.element(button("Create PDFs")).toBeDisabled();
  await input("PDF filename").fill("Certificates");
  await input("This PDF (MB)").fill("0,15");
  await input("All PDFs combined (MB)").fill("0.3");
  await button("Move down").first().click();
  await button("Create PDFs").click();
  await expect.element(page.getByText(/Still too large/)).toBeVisible();
  const request = network.mock.calls.find(([body]) => body.action === "build")?.[0];
  expect(request).toMatchObject({
    action: "build",
    plan: {
      maxBytes: 300000,
      outputs: [
        { name: "CV", parts: [{ key: "cv", version: "2" }] },
        {
          name: "Certificates",
          maxBytes: 150000,
          parts: [{ key: sources[2]!.key }, { key: report.key, pages: "3,2" }],
        },
      ],
    },
  });
  await expect.element(page.getByText("Earlier.pdf", { exact: true })).toBeVisible();
  await expect
    .element(
      page.getByText("Downloads save a copy on this device. You send the application yourself."),
    )
    .toBeVisible();
  await button("Reuse layout").click();
  await expect.element(button("Create PDFs")).toBeDisabled();
  await button("Use current versions").click();
  await expect.element(button("Create PDFs")).toBeEnabled();
});
