import {
  AuthProvidersManageScope,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts/single-server";
import { CHATGPT_USAGE_URL } from "@t3tools/shared/usageLimits";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";

import { installFakeServer } from "../../../test/fakeServer";
import { render } from "../../../test/render";
import { AppAtomRegistryProvider } from "../../rpc/atomRegistry";
import { useServerConfig } from "../../state/server";
import { useServerScope } from "../../state/session";

vi.mock(import("~/lib/runtime"), async (original) => {
  const actual = await original();
  const Layer = await import("effect/Layer");
  const { FetchHttpClient } = await import("effect/http");
  return {
    ...actual,
    layer: Layer.merge(
      actual.layer,
      Layer.succeed(FetchHttpClient.Fetch, (input, init) => globalThis.fetch(input, init)),
    ),
  };
});
vi.mock(import("@t3tools/client-runtime/single-server/session"), async (original) => {
  const [actual, { fakeSessionFactory }, Layer] = await Promise.all([
    original(),
    import("../../../test/fakeServer"),
    import("effect/Layer"),
  ]);
  return {
    ...actual,
    sessionLayer: () => Layer.succeed(actual.RpcSessionFactory, fakeSessionFactory),
  };
});

import { UsageLimitsPooled } from "./UsageLimitsPooled";

const checkedAt = "2026-10-25T16:00:00.000Z";

function managedChatGpt(instanceId: string, displayName: string): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(instanceId),
    driver: ProviderDriverKind.make("codex"),
    displayName,
    enabled: true,
    installed: true,
    version: "0.164.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: {
      checkedAt,
      windows: [],
      unavailable: { reason: "unsupported", message: "Track usage in ChatGPT." },
      externalUsage: { label: "ChatGPT usage", url: CHATGPT_USAGE_URL },
    },
  };
}

function UsageConnection() {
  const canManage = useServerScope(AuthProvidersManageScope);
  const config = useServerConfig();
  return (
    <output aria-label="Usage transport">
      {canManage && config !== null ? "ready" : "pending"}
    </output>
  );
}

async function renderPool(providers: readonly ServerProvider[], now: number) {
  await using stack = new AsyncDisposableStack();
  // Native account segments mount the real reset-credit permission/command hooks
  // even without opening a popover; no quota/reset command is invoked here.
  stack.use(installFakeServer([], { providers }));
  const pool = (at: number) => (
    <AppAtomRegistryProvider>
      <UsageConnection />
      <UsageLimitsPooled providers={providers} now={at} />
    </AppAtomRegistryProvider>
  );
  const screen = stack.use(await render(pool(now)));
  await expect
    .element(screen.getByRole("status", { name: "Usage transport" }))
    .toHaveTextContent("ready");
  const ownership = stack.move();
  return {
    ...screen,
    rerenderNow: (at: number) => screen.rerender(pool(at)),
    [Symbol.asyncDispose]: () => ownership.disposeAsync(),
  };
}

// Synthetic account presentation only, not account access or real quota/reset services.
describe("UsageLimitsPooled ChatGPT usage card", () => {
  it("names the managed connections it covers", async () => {
    const providers = [
      managedChatGpt("chatgpt_work", "ChatGPT Work"),
      managedChatGpt("chatgpt_personal", "ChatGPT Personal"),
    ];
    await using screen = await renderPool(providers, Date.parse(checkedAt));

    // Approved single-server label boundary: both independently supplied accounts
    // remain named; this public input no longer carries a machine label.
    await expect.element(screen.getByText("ChatGPT Work, ChatGPT Personal")).toBeVisible();
    await expect
      .element(screen.getByText("View usage in ChatGPT with your connected account."))
      .toBeVisible();
  });
});

describe("UsageLimitsPooled next refill", () => {
  it("skips elapsed resets while waiting for refreshed account data", async () => {
    function account(instanceId: string, usedPercent: number, resetsAt: string): ServerProvider {
      return {
        ...managedChatGpt(instanceId, instanceId),
        usageLimits: {
          checkedAt,
          windows: [{ id: "weekly", label: "Weekly", kind: "weekly", usedPercent, resetsAt }],
        },
      };
    }
    const providers = [
      account("Work", 20, "2026-10-25T17:00:00.000Z"),
      account("Personal", 60, "2026-10-25T18:00:00.000Z"),
    ];
    await using screen = await renderPool(providers, Date.parse("2026-10-25T17:30:00Z"));
    await expect.element(screen.getByText("↻ +30%", { exact: true })).toBeVisible();

    await screen.rerenderNow(Date.parse("2026-10-25T18:00:00Z"));
    await expect.element(screen.getByText(/^↻ \+\d+%$/)).not.toBeInTheDocument();
  });
});
