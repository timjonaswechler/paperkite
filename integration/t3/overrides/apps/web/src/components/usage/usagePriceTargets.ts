import type {
  ServerSettingsPatch,
  UsageModelPriceOverride,
} from "@t3tools/contracts/single-server";
import { msg } from "gt-react";
import { m } from "~/i18n/messages";
export interface UsagePriceTarget {
  readonly label: string;
  readonly prices: Readonly<Record<string, UsageModelPriceOverride>> | null;
  readonly aliases: Readonly<Record<string, string>> | null;
  readonly unavailable: string | null;
}
export type UsagePriceChange =
  | {
      readonly model: string;
      readonly price: UsageModelPriceOverride | null;
    }
  | {
      readonly model: string;
      readonly alias: string | null;
    };
export type UsagePriceWriteResult =
  | {
      readonly status: "saved";
    }
  | {
      readonly status: "failed";
      readonly error: string;
    };
export async function writeUsagePrices(input: {
  readonly target: UsagePriceTarget;
  readonly changes: readonly UsagePriceChange[];
  readonly write: (input: { patch: ServerSettingsPatch }) => Promise<{
    readonly _tag: "Success" | "Failure";
  }>;
}): Promise<UsagePriceWriteResult> {
  const { target, changes } = input;
  if (target.unavailable !== null)
    return {
      status: "failed",
      error: target.unavailable,
    };
  const prices = changes.flatMap((change) =>
    "price" in change ? [[change.model, change.price] as const] : [],
  );
  const aliases = changes.flatMap((change) =>
    "alias" in change ? [[change.model, change.alias] as const] : [],
  );
  if (aliases.length > 0 && target.aliases === null)
    return {
      status: "failed",
      error: m(msg("Update server to map models")),
    };
  try {
    const result =
      changes.length === 0
        ? {
            _tag: "Success" as const,
          }
        : await input.write({
            patch: {
              ...(prices.length > 0
                ? {
                    usagePriceOverrides: Object.fromEntries(prices),
                  }
                : {}),
              ...(aliases.length > 0
                ? {
                    usageModelAliases: Object.fromEntries(aliases),
                  }
                : {}),
            },
          });
    return result._tag === "Success"
      ? {
          status: "saved",
        }
      : {
          status: "failed",
          error: m(msg("Could not save. Try again.")),
        };
  } catch {
    return {
      status: "failed",
      error: m(msg("Could not save. Try again.")),
    };
  }
}
