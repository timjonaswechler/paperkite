import { describe, expect, it, vi } from "vite-plus/test";
import { writeUsagePrices, type UsagePriceTarget } from "./usagePriceTargets";

const price = { inputCostPerMillionTokens: 2, outputCostPerMillionTokens: 8 };
const target: UsagePriceTarget = {
  label: "Server",
  prices: { example: price },
  aliases: {},
  unavailable: null,
};

describe("single-server model price writes", () => {
  it("sends price changes, resets, and mappings atomically without a target namespace", async () => {
    const write = vi.fn(async () => ({ _tag: "Success" as const }));
    expect(
      await writeUsagePrices({
        target,
        changes: [
          { model: "new-model", price },
          { model: "example", price: null },
          { model: "alias", alias: "new-model" },
        ],
        write,
      }),
    ).toEqual({ status: "saved" });
    expect(write).toHaveBeenCalledExactlyOnceWith({
      patch: {
        usagePriceOverrides: { "new-model": price, example: null },
        usageModelAliases: { alias: "new-model" },
      },
    });
  });

  it("refuses unavailable configuration and unsupported aliases before writing", async () => {
    const write = vi.fn(async () => ({ _tag: "Success" as const }));
    expect(
      await writeUsagePrices({
        target: { ...target, unavailable: "Offline" },
        changes: [{ model: "example", price }],
        write,
      }),
    ).toEqual({ status: "failed", error: "Offline" });
    expect(
      await writeUsagePrices({
        target: { ...target, aliases: null },
        changes: [{ model: "example", alias: "new-model" }],
        write,
      }),
    ).toEqual({ status: "failed", error: "Update server to map models" });
    expect(write).not.toHaveBeenCalled();
  });

  it("returns failures for retry and skips empty writes", async () => {
    const write = vi.fn(async () => ({ _tag: "Failure" as const }));
    expect(
      (await writeUsagePrices({ target, changes: [{ model: "example", price }], write })).status,
    ).toBe("failed");
    expect(await writeUsagePrices({ target, changes: [], write })).toEqual({ status: "saved" });
    expect(write).toHaveBeenCalledTimes(1);
  });
});
