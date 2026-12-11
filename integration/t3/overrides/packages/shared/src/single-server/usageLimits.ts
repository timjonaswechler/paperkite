import {
  type ProviderConsumeResetCreditInput,
  type ServerProvider,
  type UsageLimitSourceAccount,
  type UsageLimitSourceSnapshot,
  type UsageLimitSourceSnapshots,
  PROVIDER_DISPLAY_NAMES,
} from "@t3tools/contracts";
import {
  accountKeyResolver,
  cursorUsageWindowDetails as cursorUsageWindowDetailsBase,
  hubAccountName,
  limitsNotice,
  nativeReport,
  providersWithLimits,
  type LimitAccount as BaseLimitAccount,
} from "../usageLimitsCore.ts";

import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";
export * from "../usageLimitsCore.ts";
import type {
  LimitPool as BaseLimitPool,
  LimitPoolWindow as BaseLimitPoolWindow,
  LimitPoolMember as BaseLimitPoolMember,
} from "../usageLimitsCore.ts";
export type LimitPool = BaseLimitPool<LimitAccount>;
export type LimitPoolWindow = BaseLimitPoolWindow<LimitAccount>;
export type LimitPoolMember = BaseLimitPoolMember<LimitAccount>;

export interface UsageLimitInput {
  readonly providers: readonly ServerProvider[];
  readonly usageLimitSources?: UsageLimitSourceSnapshots;
}

export interface LimitAccount extends BaseLimitAccount {
  readonly signedIn: boolean;
  readonly sourceLabel: string | null;
  readonly redeem: ProviderConsumeResetCreditInput | null;
}

function keyResolver(input: UsageLimitInput) {
  return accountKeyResolver([
    ...input.providers.filter((provider) => provider.enabled).map(nativeReport),
    ...(input.usageLimitSources ?? []).flatMap((source) => source.accounts),
  ]);
}

const nativeKey = (resolve: ReturnType<typeof keyResolver>, provider: ServerProvider) =>
  resolve(nativeReport(provider)) ?? `instance:${provider.instanceId}`;

const hubKey = (
  resolve: ReturnType<typeof keyResolver>,
  source: UsageLimitSourceSnapshot,
  account: UsageLimitSourceAccount,
) =>
  resolve(account) ??
  `source:${source.endpoint ?? source.id}:${account.id}${account.workspaceId ? `:${account.workspaceId}` : ""}`;

export function collectExternalUsageLinks(
  input: UsageLimitInput,
  accountLabel = (provider: string) => provider,
) {
  const links = new Map<
    string,
    {
      readonly label: string;
      readonly url: string;
      readonly message: string | undefined;
      readonly accounts: readonly string[];
    }
  >();
  for (const provider of providersWithLimits(input.providers)) {
    const external = provider.usageLimits?.externalUsage;
    if (!external || provider.auth.status !== "authenticated") continue;
    links.set(external.url, {
      ...external,
      message: provider.usageLimits?.unavailable?.message,
      accounts: [
        ...new Set([
          ...(links.get(external.url)?.accounts ?? []),
          accountLabel(provider.displayName ?? provider.instanceId),
        ]),
      ],
    });
  }
  return [...links.values()];
}

export function collectLimitAccounts(input: UsageLimitInput): readonly LimitAccount[] {
  const accounts = new Map<string, LimitAccount>();
  const creditSources = new Map<string, LimitAccount>();
  const hubRedeems = new Map<string, LimitAccount>();
  const planSources = new Map<string, LimitAccount>();
  const newer = (next: LimitAccount, previous: LimitAccount | undefined) =>
    !previous || Date.parse(next.limits.checkedAt) > Date.parse(previous.limits.checkedAt);
  const merge = (key: string, next: LimitAccount) => {
    if (next.redeem && "sourceId" in next.redeem && newer(next, hubRedeems.get(key))) {
      hubRedeems.set(key, next);
    }
    if (next.limits.resetCredits && newer(next, creditSources.get(key))) {
      creditSources.set(key, next);
    }
    if (next.plan && newer(next, planSources.get(key))) planSources.set(key, next);
    const previous = accounts.get(key);
    if (!previous) {
      accounts.set(key, next);
      return;
    }
    const winner = newer(next, previous) ? next : previous;
    const credit = creditSources.get(key);
    const signedIn = previous.signedIn || next.signedIn;
    const hubEmail = [previous, next].some((account) => !account.signedIn && account.email);
    const displayName = previous.displayName ?? next.displayName;
    accounts.set(key, {
      ...previous,
      displayName:
        hubEmail &&
        displayName?.toLowerCase() === PROVIDER_DISPLAY_NAMES[previous.driver]?.toLowerCase()
          ? null
          : displayName,
      plan: planSources.get(key)?.plan ?? previous.plan ?? next.plan,
      accentColor: previous.accentColor ?? next.accentColor,
      signedIn,
      sourceLabel: signedIn ? null : (previous.sourceLabel ?? next.sourceLabel),
      redeem:
        hubRedeems.get(key)?.redeem ??
        (credit ? credit.redeem : (winner.redeem ?? previous.redeem ?? next.redeem)),
      limits: { ...winner.limits, resetCredits: credit?.limits.resetCredits },
    });
  };
  const resolve = keyResolver(input);
  for (const provider of providersWithLimits(input.providers)) {
    if (!provider.usageLimits || limitsNotice(provider.usageLimits) !== null) continue;
    const key = nativeKey(resolve, provider);
    merge(key, {
      key,
      driver: provider.driver,
      displayName: provider.displayName?.trim() || null,
      email: provider.auth.email,
      plan: provider.auth.label,
      accentColor: provider.accentColor,
      signedIn: provider.auth.status === "authenticated",
      sourceLabel: null,
      redeem: { instanceId: provider.instanceId },
      limits: provider.usageLimits,
    });
  }
  for (const source of input.usageLimitSources ?? []) {
    for (const account of source.accounts) {
      if (limitsNotice(account.usageLimits) !== null) continue;
      const key = hubKey(resolve, source, account);
      merge(key, {
        key,
        driver: account.driver,
        displayName: account.email ? null : hubAccountName(account),
        email: account.email,
        plan: account.plan,
        accentColor: undefined,
        signedIn: false,
        sourceLabel: source.label,
        redeem: account.usageLimits.resetCredits?.nextCreditId
          ? {
              sourceId: source.id,
              accountId: account.id,
              creditId: account.usageLimits.resetCredits.nextCreditId,
            }
          : null,
        limits: account.usageLimits,
      });
    }
  }
  return [...accounts.values()];
}

function unshownFailedHubAccounts(
  input: UsageLimitInput,
): ReadonlyMap<UsageLimitSourceAccount, string> {
  const resolve = keyResolver(input);
  const shown = new Set<string>();
  for (const provider of providersWithLimits(input.providers)) {
    if (provider.usageLimits && limitsNotice(provider.usageLimits) === null)
      shown.add(nativeKey(resolve, provider));
  }
  for (const source of input.usageLimitSources ?? []) {
    for (const account of source.accounts) {
      if (limitsNotice(account.usageLimits) === null) shown.add(hubKey(resolve, source, account));
    }
  }
  const failed = new Map<UsageLimitSourceAccount, string>();
  for (const source of input.usageLimitSources ?? []) {
    for (const account of source.accounts) {
      if (
        account.usageLimits.unavailable?.reason !== "probeFailed" ||
        shown.has(hubKey(resolve, source, account))
      )
        continue;
      failed.set(account, account.email ?? hubAccountName(account));
    }
  }
  return failed;
}

export function collectLimitNotices(
  input: UsageLimitInput,
  resolve: MFunctionType = mFallback,
): readonly string[] {
  const notices = new Set<string>();
  const failed = unshownFailedHubAccounts(input);
  for (const provider of providersWithLimits(input.providers)) {
    const limits = provider.usageLimits;
    if (
      limits?.unavailable?.reason === "unsupported" &&
      (!limits.unavailable.message || limits.externalUsage)
    )
      continue;
    const notice = limits ? limitsNotice(limits, resolve) : null;
    if (notice) notices.add(`${provider.displayName?.trim() || provider.driver}: ${notice}`);
  }
  for (const source of input.usageLimitSources ?? []) {
    if (source.error) notices.add(`${source.label}: ${source.error}`);
    else if (source.accounts.length === 0)
      notices.add(resolve(msg("{source}: No accounts reported.", { source: source.label })));
    for (const account of source.accounts) {
      const name = failed.get(account);
      if (name !== undefined)
        notices.add(`${source.label} · ${name}: ${limitsNotice(account.usageLimits, resolve)}`);
    }
  }
  return [...notices];
}

export function cursorUsageWindowDetails(
  id: string,
  pool: LimitPool,
  resolve: MFunctionType = mFallback,
) {
  const details = cursorUsageWindowDetailsBase(id, pool);
  if (!details) return details;
  const copy =
    id === "totalPercentUsed"
      ? {
          label: msg("Overall", { $context: "usage limit covering the whole plan" }),
          description: msg("All usage on your plan this billing cycle."),
        }
      : id === "autoPercentUsed"
        ? {
            label: msg("Cursor Models"),
            description: msg("Grok, Composer, and Auto use this allowance."),
          }
        : {
            label: msg("Other Models"),
            description: msg(
              "Usage allowance for third-party models such as Claude, GPT, and Gemini.",
            ),
          };
  return {
    ...details,
    label: details.label === null ? null : resolve(copy.label),
    description: details.description === undefined ? undefined : resolve(copy.description),
  };
}
