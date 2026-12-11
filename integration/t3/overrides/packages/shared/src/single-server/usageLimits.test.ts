import {
  ProviderDriverKind,
  ProviderInstanceId,
  UsageLimitSourceId,
  type ServerProvider,
  type UsageLimitSourceSnapshot,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  collectLimitAccounts,
  collectLimitNotices,
  collectLimitPools,
  displayLimitWindows,
} from "./usageLimits.ts";

const window = { id: "primary", kind: "session", label: "Session", usedPercent: 20 } as const;
const checkedAt = "2026-09-03T11:00:00Z";
function provider(id: string, extra: Partial<ServerProvider> = {}): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(id),
    driver: ProviderDriverKind.make("codex"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    checkedAt,
    auth: { status: "authenticated", email: "same@example.com", workspaceId: "work-a" },
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: { checkedAt, windows: [window] },
    ...extra,
  };
}
function source(id: string, endpoint = "https://hub.test/one"): UsageLimitSourceSnapshot {
  return {
    id: UsageLimitSourceId.make(id),
    kind: "cliproxy",
    label: id,
    endpoint,
    origin: "https://hub.test",
    checkedAt,
    accounts: [
      {
        id: "login.json",
        driver: ProviderDriverKind.make("codex"),
        email: "SAME@example.com",
        workspaceId: "work-a",
        usageLimits: {
          checkedAt,
          windows: [{ ...window, usedPercent: 70 }],
          resetCredits: { availableCount: 2, nextCreditId: "hub-credit" },
        },
      },
    ],
  };
}

describe("single-server limit accounts", () => {
  it("merges actual logins, keeps the freshest quota/credit balance, and redeems through the hub", () => {
    const accounts = collectLimitAccounts({
      providers: [
        provider("one", {
          usageLimits: {
            checkedAt: "2026-09-03T12:00:00Z",
            windows: [window],
            resetCredits: { availableCount: 3, nextCreditId: "native-credit" },
          },
        }),
        provider("duplicate"),
      ],
      usageLimitSources: [source("hub")],
    });
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({
      key: "codex:same@example.com:work-a",
      signedIn: true,
      sourceLabel: null,
      redeem: { sourceId: "hub", accountId: "login.json", creditId: "hub-credit" },
    });
    expect(accounts[0]?.limits.windows[0]?.usedPercent).toBe(20);
    expect(accounts[0]?.limits.resetCredits?.availableCount).toBe(3);
    expect(accounts[0]).not.toHaveProperty("environments");
  });

  it("does not merge distinct workspaces or an ambiguous workspace-free report", () => {
    const accounts = collectLimitAccounts({
      providers: [
        provider("a"),
        provider("b", {
          auth: { status: "authenticated", email: "same@example.com", workspaceId: "work-b" },
        }),
        provider("unknown", { auth: { status: "authenticated", email: "same@example.com" } }),
      ],
    });
    expect(accounts.map((account) => account.key)).toEqual([
      "codex:same@example.com:work-a",
      "codex:same@example.com:work-b",
      "instance:unknown",
    ]);
  });

  it("deduplicates anonymous hub accounts by endpoint, not merely origin or account filename", () => {
    const anonymous = (id: string, endpoint: string) => {
      const hub = source(id, endpoint);
      return {
        ...hub,
        accounts: hub.accounts.map((account) => ({
          ...account,
          email: undefined,
          workspaceId: undefined,
        })),
      };
    };
    const accounts = collectLimitAccounts({
      providers: [],
      usageLimitSources: [
        anonymous("first", "https://hub.test/one"),
        anonymous("alias", "https://hub.test/one"),
        anonymous("other", "https://hub.test/two"),
      ],
    });
    expect(accounts).toHaveLength(2);
    expect(accounts.every((account) => !account.signedIn)).toBe(true);
  });

  it("reports only failed hub accounts not covered by a usable account row", () => {
    const hub = source("hub");
    const failedLimits = {
      checkedAt,
      windows: [],
      unavailable: { reason: "probeFailed" as const, message: "Probe offline" },
    };
    const matching = { ...hub.accounts[0]!, usageLimits: failedLimits };
    const orphan = { ...matching, id: "orphan.json", email: "orphan@example.com" };
    expect(
      collectLimitNotices({
        providers: [provider("native")],
        usageLimitSources: [{ ...hub, accounts: [matching, orphan] }],
      }),
    ).toEqual(["hub · orphan@example.com: Probe offline"]);
  });

  it("pools real deduplicated accounts with known plan capacities", () => {
    const accounts = collectLimitAccounts({
      providers: [
        provider("plus", {
          auth: {
            status: "authenticated",
            email: "plus@example.com",
            label: "ChatGPT Plus Subscription",
          },
          usageLimits: { checkedAt, windows: [{ ...window, usedPercent: 20 }] },
        }),
        provider("pro", {
          auth: {
            status: "authenticated",
            email: "pro@example.com",
            label: "ChatGPT Pro 100 Subscription",
          },
          usageLimits: { checkedAt, windows: [{ ...window, usedPercent: 80 }] },
        }),
      ],
    });
    const pool = collectLimitPools(accounts, Date.parse(checkedAt))[0]!;
    // A Plus seat has one share and a Pro 100 seat five: (20 + 5 * 80) / 6 = 70.
    expect(displayLimitWindows(pool)[0]).toMatchObject({ usedPercent: 70, remainingPercent: 30 });
  });
});
