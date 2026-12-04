import {
  SimlockDeviceHostConfig,
  type SettingsSecretValue,
  type SimlockDeviceHostConfig as SimlockDeviceHostConfigType,
} from "@t3tools/contracts/single-server";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { msg } from "gt-react";
import { m, type MessageResolver } from "../../i18n/messages";
const parseSimlockDeviceHostDraft = Schema.decodeUnknownOption(SimlockDeviceHostConfig);
export const newSimlockDeviceHost = (id: string): SimlockDeviceHostConfigType => ({
  kind: "simlock",
  id,
  label: "Simlock",
  gatewayUrl: "",
  agentToken: "",
  maxLeases: 2,
  maxLeaseMinutes: 60,
});
/** Adds, replaces, or removes one Simlock host. */
export function updateSimlockDeviceHosts(
  hosts: ReadonlyArray<SimlockDeviceHostConfigType>,
  host: SimlockDeviceHostConfigType,
  remove: boolean,
): ReadonlyArray<SimlockDeviceHostConfigType> {
  if (remove) return hosts.filter((candidate) => candidate.id !== host.id);
  return hosts.some((candidate) => candidate.id === host.id)
    ? hosts.map((candidate) => (candidate.id === host.id ? host : candidate))
    : [...hosts, host];
}
/** Why the shared fields keep a draft from saving, or null; tokens are checked per environment. */
export function simlockDeviceHostProblem(
  host: SimlockDeviceHostConfigType,
  resolve: MessageResolver = m,
): string | null {
  const withToken = { ...host, agentToken: "token" };
  if (Option.isSome(parseSimlockDeviceHostDraft(withToken))) return null;
  if (!host.label.trim()) return resolve(msg("Give the host a label."));
  // With in-range limits, a draft that still fails has a bad gateway URL.
  return Option.isNone(
    parseSimlockDeviceHostDraft({ ...withToken, maxLeases: 1, maxLeaseMinutes: 60 }),
  )
    ? resolve(msg("Enter the gateway's origin, such as https://gateway.example.ts.net:4700."))
    : resolve(msg("Keep the limits within the ranges shown."));
}
export function simlockLeaseLimits(
  host: SimlockDeviceHostConfigType,
  resolve: MessageResolver = m,
) {
  return resolve(
    msg(
      "{count, plural, one {Up to {count} device at once, each released after {minutes} min} other {Up to {count} devices at once, each released after {minutes} min}}",
      { count: host.maxLeases, minutes: host.maxLeaseMinutes },
    ),
  );
}

/** A token field: the environment's saved token, a replacement or secret reference, or none. */
export type SimlockTokenEntry =
  | {
      kind: "saved";
    }
  | {
      kind: "new";
      value: SettingsSecretValue;
    }
  | {
      kind: "cleared";
    };
/**
 * The host list each environment saves: the shared fields everywhere, and each environment's own
 * token, which may stay blank until later. Saved tokens arrive redacted; sending one back keeps it.
 */
export function planSimlockDeviceHostSave(
  hosts: readonly SimlockDeviceHostConfigType[],
  draft: SimlockDeviceHostConfigType,
  entry: SimlockTokenEntry,
  resolve: MessageResolver = m,
): { readonly problem: string } | { readonly hosts: readonly SimlockDeviceHostConfigType[] } {
  const problem = simlockDeviceHostProblem(draft, resolve);
  if (problem) return { problem };
  const saved = hosts.find((host) => host.id === draft.id)?.agentToken ?? "";
  const agentToken =
    entry.kind === "saved"
      ? saved
      : entry.kind === "new"
        ? typeof entry.value === "string"
          ? entry.value.trim()
          : entry.value
        : "";
  return { hosts: updateSimlockDeviceHosts(hosts, { ...draft, agentToken }, false) };
}
