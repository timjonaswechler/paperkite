import { ThreadId, type DiscoveredLocalServer } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

const shell = vi.hoisted(() => ({
  openExternal: vi.fn(async (_url: string) => undefined),
  httpUrl: "http://192.168.10.8:14773" as string | null,
  toast: vi.fn(),
}));

vi.mock("~/env", () => ({ isElectron: true }));
vi.mock(import("../../state/session"), async (importOriginal) => ({
  ...(await importOriginal()),
  useServerScope: () => true,
  readPreparedConnection: () =>
    shell.httpUrl === null
      ? null
      : {
          httpUrl: shell.httpUrl,
          socketUrl: "ws://192.168.10.8:14773/api/ws",
          label: "Connected fixture",
        },
}));
vi.mock(import("../../state/environments"), async (importOriginal) => ({
  ...(await importOriginal()),
  useServer: (() => ({
    connection: { phase: "connected" },
    serverConfig: null,
  })) as never,
}));
vi.mock(import("../../localApi"), async (importOriginal) => ({
  ...(await importOriginal()),
  readLocalApi: (() => ({ shell })) as never,
}));

vi.mock(import("../../portDiscoveryState"), async (importOriginal) => ({
  ...(await importOriginal()),
  useThreadDiscoveredPorts: () =>
    Array.from(
      { length: 10 },
      (_, index) =>
        ({
          pid: index,
          port: 3000 + index,
          url: `http://localhost:${3000 + index}`,
          terminal: null,
          processName: "node",
        }) as DiscoveredLocalServer,
    ),
}));

vi.mock(import("../ui/toast"), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, toastManager: { ...actual.toastManager, add: shell.toast } };
});

import { render } from "../../../test/render";
import { ThreadServersPanel } from "./ThreadServersPanel";

const panel = (threadId: string) => <ThreadServersPanel threadId={ThreadId.make(threadId)} />;

it("pages servers four at a time, collapses back, and resets on thread switch", async () => {
  await using screen = await render(panel("a"));
  const count = (selector: string) => screen.container.querySelectorAll(selector).length;
  const expectRows = (rows: number) => vi.waitFor(() => expect(count("li")).toBe(rows));

  await expectRows(4);
  await page.getByRole("button", { name: "Show 4 more" }).click();
  await expectRows(8);
  expect(count("[data-thread-details-server-overflow]")).toBe(4);
  await page.getByRole("button", { name: "Show 2 more" }).click();
  await expectRows(10);
  await page.getByRole("button", { name: "Show less" }).click();
  await expectRows(4);

  await page.getByRole("button", { name: "Show 4 more" }).click();
  await expectRows(8);
  await screen.rerender(panel("b"));
  await expectRows(4);
  await screen.rerender(panel("a"));
  await expectRows(4);
});

it.each([
  { httpUrl: "http://192.168.10.8:14773", opens: true },
  { httpUrl: "https://public.test", opens: false },
  { httpUrl: null, opens: false },
])("modified click never falls back to browser loopback ($httpUrl)", async ({ httpUrl, opens }) => {
  shell.openExternal.mockClear();
  shell.toast.mockClear();
  shell.httpUrl = httpUrl;
  await using _screen = await render(panel("a"));
  await page.getByText("localhost:3000", { exact: true }).click({ modifiers: ["ControlOrMeta"] });
  if (opens) {
    await vi.waitFor(() =>
      expect(shell.openExternal).toHaveBeenCalledExactlyOnceWith("http://192.168.10.8:3000/"),
    );
    expect(shell.toast).not.toHaveBeenCalled();
  } else {
    expect(shell.openExternal).not.toHaveBeenCalled();
    expect(shell.toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Unable to open in browser" }),
    );
  }
});
