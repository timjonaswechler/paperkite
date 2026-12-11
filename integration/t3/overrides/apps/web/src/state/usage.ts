import { useAtomValue } from "@effect/atom-react";
import { runAtomCommand } from "@t3tools/client-runtime/single-server/state/runtime";
import {
  USAGE_CONTRACT_VERSION,
  type UsageProviderKind,
  type UsageSummary,
  type UsageSummaryInput,
} from "@t3tools/contracts";
import { AuthDiagnosticsReadScope } from "@t3tools/contracts/single-server";
import { useState } from "react";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useServer } from "./environments";
import { useServerQuery } from "./query";
import { server, serverSettingsAtom } from "./server";
import { readServerScope, useServerScope } from "./session";
import { summarizeUsage, type MergedUsage } from "./usageSummary";

export interface ServerUsageStatus {
  readonly label: string;
  readonly connectionPhase: string;
  readonly error: string | null;
  readonly summary: UsageSummary | null;
  readonly canReadDiagnostics: boolean;
}
export interface UsageView {
  readonly status: ServerUsageStatus;
  readonly merged: MergedUsage;
  readonly shown: { readonly window: UsageSummaryInput; readonly merged: MergedUsage } | null;
  readonly isPending: boolean;
  readonly isPartial: boolean;
  readonly refresh: (input?: UsageSummaryInput) => Promise<void>;
}
const NO_HIDDEN_PROVIDERS: ReadonlySet<UsageProviderKind> = new Set();
export function useUsage(
  input: UsageSummaryInput,
  hiddenProviders: ReadonlySet<UsageProviderKind> = NO_HIDDEN_PROVIDERS,
): UsageView {
  const presentation = useServer();
  const canRead = useServerScope(AuthDiagnosticsReadScope);
  const filter = useAtomValue(serverSettingsAtom, (settings) => settings.usageModelFilter);
  const queryInput = { ...input, modelFilter: filter };
  const result = useServerQuery(canRead ? server.usageSummary(queryInput) : null);
  const derive = (summary: UsageSummary | null) =>
    summarizeUsage(
      summary === null || hiddenProviders.size === 0
        ? summary
        : {
            ...summary,
            buckets: summary.buckets.filter((bucket) => !hiddenProviders.has(bucket.provider)),
            sources: summary.sources.filter(
              (source) => !hiddenProviders.has(source.fingerprint.provider),
            ),
          },
      USAGE_CONTRACT_VERSION,
    );
  const [derived, setDerived] = useState(() => ({
    summary: result.data,
    hidden: hiddenProviders,
    merged: derive(result.data),
  }));
  let current = derived;
  if (derived.summary !== result.data || derived.hidden !== hiddenProviders) {
    current = { summary: result.data, hidden: hiddenProviders, merged: derive(result.data) };
    setDerived(current);
  }
  const summary = result.data;
  const merged = current.merged;
  const [lastAnswered, setLastAnswered] = useState<{
    window: UsageSummaryInput;
    merged: MergedUsage;
    hidden: ReadonlySet<UsageProviderKind>;
  } | null>(null);
  if (
    summary !== null &&
    (lastAnswered?.merged !== merged ||
      lastAnswered.window !== input ||
      lastAnswered.hidden !== hiddenProviders)
  )
    setLastAnswered({ window: input, merged, hidden: hiddenProviders });
  const isPending = canRead && result.isPending && summary === null;
  const shown =
    summary !== null
      ? { window: input, merged }
      : lastAnswered?.hidden === hiddenProviders
        ? lastAnswered
        : isPending
          ? null
          : { window: input, merged };
  return {
    status: {
      label: presentation.label,
      connectionPhase: presentation.connection.phase,
      error: result.error,
      summary: result.data,
      canReadDiagnostics: canRead,
    },
    merged,
    shown,
    isPending,
    isPartial: false,
    refresh: async (nextInput) => {
      if (!readServerScope(AuthDiagnosticsReadScope)) return;
      await runAtomCommand(appAtomRegistry, server.refreshUsageRates, {}, { reportFailure: false });
      appAtomRegistry.refresh(
        server.usageSummary({ ...(nextInput ?? input), modelFilter: filter }),
      );
    },
  };
}
export { summarizeUsage } from "./usageSummary";
