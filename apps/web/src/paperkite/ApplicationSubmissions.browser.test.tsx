import "~/index.css";
import type { PackageRecord } from "@paperkite/contracts/packages";
import type { SubmissionRecord, SubmissionRequest } from "@paperkite/contracts/submissions";
import { createRef, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { ApplicationSubmissions } from "./ApplicationSubmissions";
import { requestPackage } from "./documents/packageApi";
import { requestSubmission } from "./submissionApi";

vi.mock(import("./submissionApi"), () => ({ requestSubmission: vi.fn() }));
vi.mock(import("./documents/packageApi"), () => ({ requestPackage: vi.fn() }));

const app = "aaaaaaaa-1111-1111-1111-111111111111";
const other = "bbbbbbbb-1111-1111-1111-111111111111";
const oldPackage: PackageRecord = {
  id: "cccccccc-1111-1111-1111-111111111111",
  created: 1,
  sources: [
    { key: "cv", version: "2", name: "cv", format: "pdf", pages: "", pageCount: null, size: null },
  ],
  plan: {
    compact: false,
    maxBytes: null,
    outputs: ["Application", "Only CV"].map((name) => ({
      name,
      maxBytes: null,
      parts: [{ key: "cv", version: "2", pages: "" }],
    })),
  },
  files: [0, 1].map(() => ({ bytes: 2, initial: 2, count: 1, dpi: 0 })),
};
const recent: PackageRecord = {
  ...oldPackage,
  id: "dddddddd-1111-1111-1111-111111111111",
  created: 100000,
  sources: [{ ...oldPackage.sources[0]!, version: "3" }],
  plan: {
    ...oldPackage.plan,
    outputs: [{ ...oldPackage.plan.outputs[0]!, parts: [{ key: "cv", version: "3", pages: "" }] }],
  },
  files: [oldPackage.files[0]!],
};
const button = (name: string) => page.getByRole("button", { name, exact: true });
async function channel(name: string) {
  await page.getByRole("combobox", { name: "Submission channel" }).click();
  await page.getByRole("option", { name, exact: true }).click();
}
function fixture(options: { failFirst?: boolean; conflict?: boolean } = {}) {
  const entries: SubmissionRecord[] = [];
  const requests: SubmissionRequest[] = [];
  const submissions = vi.mocked(requestSubmission).mockImplementation(async (request) => {
    requests.push(request);
    if (request.action === "list")
      return {
        type: "state",
        entries: request.applicationId === app ? [...entries] : [],
        packages: [oldPackage, recent],
      };
    if (options.conflict) return { type: "error", reason: "conflict" };
    const record = {
      id: request.id,
      position: request.position,
      revision: request.revision + 1,
      date: request.date,
      channel: request.channel,
      documents: request.documents,
    };
    const index = entries.findIndex((e) => e.id === request.id);
    if (index >= 0) entries[index] = record;
    else entries.push(record);
    if (options.failFirst) {
      options.failFirst = false;
      return { type: "error", reason: "storage" };
    }
    return { type: "saved", record };
  });
  const packages = vi.mocked(requestPackage).mockImplementation(async (request) =>
    request.action === "list"
      ? {
          type: "state",
          sources: [],
          history: request.before ? [oldPackage] : [recent],
          more: !request.before,
        }
      : request.action === "read"
        ? { type: "pdf", data: "JVBERg==" }
        : { type: "error", reason: "storage" },
  );
  return {
    entries,
    requests,
    [Symbol.dispose]() {
      submissions.mockReset();
      packages.mockReset();
    },
  };
}

it("offers the editor only once after changing status and never records a skipped submission", async () => {
  using state = fixture();
  const discardRef = createRef<() => void>();
  function Overview({ applicationId }: { applicationId: string }) {
    const [requested, setRequested] = useState<string | null>(app);
    return (
      <ApplicationSubmissions
        key={applicationId}
        applicationId={applicationId}
        discardRef={discardRef}
        requested={requested === applicationId}
        onRequestHandled={() => setRequested(null)}
      />
    );
  }
  await using screen = await render(<Overview applicationId={app} />);
  await button("Skip").click();
  await expect.element(button("Record submission")).toBeVisible();
  await screen.rerender(<Overview applicationId={other} />);
  await expect.element(button("Record submission")).toBeVisible();
  await screen.rerender(<Overview applicationId={app} />);
  await expect.element(button("Record submission")).toBeVisible();
  expect(state.requests.filter((r) => r.action === "save")).toHaveLength(0);
  expect(discardRef.current).toBeNull();
});

it.each([390, 1050])(
  "selects an exact old PDF subset, retains a failed save for retry and downloads the saved PDF at %i px",
  async (width) => {
    await page.viewport(width, 850);
    using state = fixture({ failFirst: true });
    const discardRef = createRef<() => void>();
    await using screen = await render(
      <ApplicationSubmissions applicationId={app} discardRef={discardRef} />,
    );
    await button("Record submission").click();
    await vi.waitFor(() => expect(page.getByRole("checkbox").all()).toHaveLength(1));
    await button("Load more").click();
    await vi.waitFor(() => expect(page.getByRole("checkbox").all()).toHaveLength(3));
    for (const checkbox of page.getByRole("checkbox").all())
      await expect.element(checkbox).not.toBeChecked();
    await expect.element(button("Save submission")).toBeDisabled();
    await channel("Application portal");
    await page.getByRole("checkbox", { name: /Only CV.pdf/ }).click();
    if (width > 800) {
      await button("Assign later").click();
      await button("Select PDFs").click();
    } else {
      const mode = page.getByRole("combobox", { name: "Submitted documents" });
      await mode.click();
      await page.getByRole("option", { name: "Assign later" }).click();
      await mode.click();
      await page.getByRole("option", { name: "Select PDFs" }).click();
    }
    await expect.element(page.getByRole("checkbox", { name: /Only CV.pdf/ })).toBeChecked();
    await button("Cancel").click();
    await button("Keep editing").click();
    await expect.element(page.getByRole("checkbox", { name: /Only CV.pdf/ })).toBeChecked();
    expect(discardRef.current).toBeTypeOf("function");
    await button("Save submission").click();
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(
        "Could not confirm the save. Your details are still here. Try again with the same details.",
      );
    await button("Save submission").click();
    await expect.element(button("Record additional submission")).toBeVisible();
    const saves = state.requests.filter((r) => r.action === "save");
    expect(saves).toHaveLength(2);
    expect(saves[1]).toEqual(saves[0]);
    expect(saves[0]).toMatchObject({
      applicationId: app,
      documents: { mode: "pdfs", files: [{ packageId: oldPackage.id, index: 1 }] },
    });
    expect(state.entries).toHaveLength(1);
    await expect
      .element(page.getByText("Application.pdf", { exact: true }))
      .not.toBeInTheDocument();
    await expect.element(page.getByText("Only CV.pdf", { exact: true })).toBeVisible();
    const downloads: string[] = [];
    using _click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      if (this.href.startsWith("blob:")) downloads.push(this.download);
    });
    await button("Download PDF").click();
    await vi.waitFor(() => expect(downloads).toEqual(["Only CV.pdf"]));
    expect(vi.mocked(requestPackage).mock.calls.at(-1)?.[0]).toMatchObject({
      action: "read",
      applicationId: app,
      id: oldPackage.id,
      index: 1,
    });
    expect(state.requests.filter((r) => r.action === "save")).toHaveLength(2);
    await button("Edit submission").click();
    await expect.element(button("Load more")).toBeVisible();
    await expect.element(page.getByRole("checkbox", { name: /Only CV.pdf/ })).toBeChecked();
    await button("Load more").click();
    await vi.waitFor(() => expect(page.getByRole("checkbox").all()).toHaveLength(3));
    expect(screen.container.scrollWidth).toBeLessThanOrEqual(width);
  },
);

it("keeps no-file and unknown submissions distinct and corrects a follow-up without replacing the original", async () => {
  await page.viewport(1050, 850);
  using state = fixture();
  const discardRef = createRef<() => void>();
  await using screen = await render(
    <ApplicationSubmissions key={app} applicationId={app} discardRef={discardRef} />,
  );
  await button("Record submission").click();
  await channel("Application portal");
  await page.getByRole("button", { name: "Without a file", exact: true }).click();
  await button("Save submission").click();
  await expect.element(page.getByText("No file submitted", { exact: true })).toBeVisible();
  await button("Record additional submission").click();
  await channel("Email");
  await page.getByRole("button", { name: "Assign later", exact: true }).click();
  await button("Save additional submission").click();
  await expect
    .element(page.getByText("Submitted files: not yet assigned", { exact: true }))
    .toBeVisible();
  await button("Edit additional submission").click();
  await channel("Post");
  await page.getByRole("button", { name: "Without a file", exact: true }).click();
  await button("Save additional submission").click();
  await expect.element(button("Edit additional submission")).toBeVisible();
  expect(state.entries.map((e) => [e.revision, e.channel, e.documents.mode])).toEqual([
    [1, "portal", "none"],
    [2, "post", "none"],
  ]);
  await screen.rerender(
    <ApplicationSubmissions key={other} applicationId={other} discardRef={discardRef} />,
  );
  await button("Record submission").click();
  await expect
    .element(page.getByText("No file submitted", { exact: true }))
    .not.toBeInTheDocument();
  await channel("In person");
  await page.getByRole("button", { name: "Assign later", exact: true }).click();
  await button("Save submission").click();
  await vi.waitFor(() => expect(state.entries).toHaveLength(3));
  expect(state.requests.filter((r) => r.action === "save").at(-1)).toMatchObject({
    applicationId: other,
    position: 0,
    channel: "personal",
    documents: { mode: "later" },
  });
});

it("retains stale edits and invalid dates, and guards cancellation of an unsaved entry", async () => {
  await page.viewport(1050, 850);
  using _state = fixture({ conflict: true });
  const discardRef = createRef<() => void>();
  await using _screen = await render(
    <ApplicationSubmissions applicationId={app} discardRef={discardRef} />,
  );
  await button("Record submission").click();
  await channel("Other");
  await page.getByRole("button", { name: "Assign later", exact: true }).click();
  await page.getByLabelText("Submitted on").fill("2099-01-01");
  await expect.element(button("Save submission")).toBeDisabled();
  await page.getByLabelText("Submitted on").fill("2020-12-01");
  await button("Save submission").click();
  await expect
    .element(page.getByRole("alert"))
    .toHaveTextContent(
      "This submission changed in another tab. Your unsaved details are still here. Cancel and reopen the entry to use the saved version.",
    );
  await expect.element(page.getByLabelText("Submitted on")).toHaveValue("2020-12-01");
  await expect.element(button("Save submission")).toBeDisabled();
  await button("Cancel").click();
  await button("Discard changes").click();
  await expect.element(button("Record submission")).toBeVisible();
  expect(discardRef.current).toBeNull();
});
