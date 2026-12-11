import type { ManagedPolicySummary } from "@t3tools/contracts";
import type { ProviderDriverKind } from "@t3tools/contracts/single-server";
import { msg } from "gt-react";

import { m, type MessageResolver } from "../i18n/messages";

import { useServerConfig } from "./server";

function useManagedPolicy(): ManagedPolicySummary | undefined {
  return useServerConfig()?.managedPolicy;
}
export const usePrimaryManagedPolicy = useManagedPolicy;

/** What usage-data notices say when the policy turns product analytics off. */
export function managedTelemetryOffMessage(
  policy: ManagedPolicySummary | undefined,
  resolve: MessageResolver = m,
): string | undefined {
  return policy?.limits?.telemetry === false
    ? resolve(
        msg("{organization} turned off anonymous usage data.", {
          organization: policy.organization,
        }),
      )
    : undefined;
}

export interface ManagedInstanceLocks {
  /** Keys inside the instance's `config` users cannot change. */
  readonly configKeys: ReadonlySet<string>;
  /** Environment variables users cannot edit, rename, or remove. */
  readonly environmentNames: ReadonlySet<string>;
  /** Under a runtime-mode ceiling every variable is the administrator's, not only named ones. */
  readonly wholeEnvironment: boolean;
  readonly reason: string;
}

/** What the policy pins on instances of `driver`, or undefined when nothing is. */
export function managedInstanceLocks(
  policy: ManagedPolicySummary | undefined,
  driver: ProviderDriverKind,
  resolve: MessageResolver = m,
): ManagedInstanceLocks | undefined {
  const paths = policy?.limits?.providers?.lockedInstanceFields?.[driver];
  if (policy === undefined || paths === undefined || paths.length === 0) return undefined;
  const fieldsUnder = (prefix: string) =>
    new Set(paths.flatMap((path) => (path.startsWith(prefix) ? [path.slice(prefix.length)] : [])));
  return {
    configKeys: fieldsUnder("config."),
    environmentNames: fieldsUnder("environment."),
    wholeEnvironment: paths.includes("environment"),
    reason: resolve(msg("Managed by {organization}.", { organization: policy.organization })),
  };
}
