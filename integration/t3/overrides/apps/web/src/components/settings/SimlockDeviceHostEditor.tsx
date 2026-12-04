import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isSecretReference,
  type SettingsSecretValue,
  type SimlockDeviceHostConfig,
} from "@t3tools/contracts/single-server";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
import { T, useGT, useMessages } from "gt-react";
import { XIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { m } from "~/i18n/messages";
import { deviceSimlockIdentityCheck } from "../../state/device";

import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { SecretSourceInput, useSecretSources } from "./SecretSourceInput";
import {
  planSimlockDeviceHostSave,
  simlockDeviceHostProblem,
  type SimlockTokenEntry,
} from "./simlockDeviceHostsSettings.logic";
const failureMessage = (cause: Cause.Cause<unknown>) => {
  const error = Cause.squash(cause);
  return error instanceof Error ? (thrownErrorMessage(error, m) ?? error.message) : String(error);
};
/** The gateway each environment's own agent-device points at, if any. */

const NO_CHECK = Atom.make(AsyncResult.initial()).pipe(Atom.withLabel("simlock-identity:none"));
/** Shared fields once, then one agent token per environment: Simlock counts leases per token. */
export function SimlockDeviceHostEditor(props: {
  host: SimlockDeviceHostConfig;
  isNew: boolean;
  hosts: readonly SimlockDeviceHostConfig[];
  busy: boolean;
  onSave: (host: SimlockDeviceHostConfig, token: SimlockTokenEntry) => void;
  onClose: () => void;
}) {
  const messages = useMessages();
  const gt = useGT();
  const [draft, setDraft] = useState(props.host);
  const [urlEdited, setUrlEdited] = useState(false);
  const gateway = useAtomValue(props.isNew ? deviceSimlockIdentityCheck({}) : NO_CHECK);
  const detectedUrl = AsyncResult.isSuccess(gateway) ? gateway.value?.gatewayUrl : undefined;
  const gatewayUrl = urlEdited || draft.gatewayUrl ? draft.gatewayUrl : (detectedUrl ?? "");
  const saved = props.hosts.find((host) => host.id === props.host.id)?.agentToken ?? "";
  const [token, setToken] = useState<SimlockTokenEntry>(
    saved ? { kind: "saved" } : { kind: "cleared" },
  );
  const next: SimlockDeviceHostConfig = {
    ...draft,
    label: draft.label.trim(),
    gatewayUrl: gatewayUrl.trim(),
  };
  const checkUrl = simlockDeviceHostProblem(next) === null ? next.gatewayUrl : null;
  // Environments whose token field holds a secret reference that cannot be saved yet.
  const [validToken, setValidToken] = useState(true);
  const plan = planSimlockDeviceHostSave(props.hosts, next, token, messages);
  const problem =
    "problem" in plan ? plan.problem : !validToken ? gt("Enter a valid secret reference.") : null;

  const limit = (
    field: "maxLeases" | "maxLeaseMinutes",
    label: string,
    min: number,
    max: number,
  ) => (
    <label className="block space-y-1.5">
      <span>{label}</span>
      <Input
        type="number"
        min={min}
        max={max}
        value={draft[field]}
        disabled={props.busy}
        onChange={(event) => {
          const value = Number(event.target.value);
          setDraft((current) => ({ ...current, [field]: value }));
        }}
      />
    </label>
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !props.busy) props.onClose();
      }}
    >
      <DialogPopup showCloseButton={!props.busy}>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (problem === null && !props.busy) props.onSave(next, token);
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {props.isNew ? gt("Add Simlock host") : gt("Edit Simlock host")}
            </DialogTitle>
            <DialogDescription>
              {gt(
                "The server leases devices from your Simlock gateway and releases them when they close.",
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <label className="block space-y-1.5 text-sm">
              <span>
                <T>Name</T>
              </span>
              <Input
                autoFocus
                required
                value={draft.label}
                disabled={props.busy}
                onChange={(event) => {
                  const label = event.target.value;
                  setDraft((current) => ({ ...current, label }));
                }}
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span>
                <T>Gateway URL</T>
              </span>
              <Input
                required
                type="url"
                placeholder="https://gateway.example.ts.net:4700"
                value={gatewayUrl}
                disabled={props.busy}
                onChange={(event) => {
                  const gatewayUrl = event.target.value;
                  setUrlEdited(true);
                  setDraft((current) => ({ ...current, gatewayUrl }));
                }}
              />
            </label>
            <div className="space-y-3">
              <SimlockTokenField
                hostId={props.isNew ? null : props.host.id}
                gatewayUrl={checkUrl}
                label={gt("Agent token")}
                token={token}
                saved={saved}
                busy={props.busy}
                onChange={setToken}
                onValidityChange={setValidToken}
              />
              <p className="text-xs text-muted-foreground">
                {
                  <T>
                    Leases, drives, and streams devices. Create one with{" "}
                    <code>simlock --gateway token create --role agent</code>, or leave it blank to
                    add it later. A blank token uses the machine's{" "}
                    <code>AGENT_DEVICE_DAEMON_AUTH_TOKEN</code> when its{" "}
                    <code>AGENT_DEVICE_DAEMON_BASE_URL</code> is this gateway.
                  </T>
                }
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              {limit("maxLeases", gt("Devices at once"), 1, 20)}
              {limit("maxLeaseMinutes", gt("Lease minutes"), 5, 240)}
            </div>
            <p className="text-xs text-muted-foreground">
              {props.isNew
                ? gt("A lease ends after the lease minutes even while in use.")
                : gt(
                    "A lease ends after the lease minutes even while in use. Saving restarts this host, which releases its devices.",
                  )}
            </p>
            {problem === null || !gatewayUrl ? null : (
              <p className="text-xs text-destructive" role="alert">
                {problem}
              </p>
            )}
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={props.busy} onClick={props.onClose}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={props.busy || problem !== null}>
              {props.busy ? <Spinner size="xs" /> : null} <T>Save host</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
function SimlockTokenField(props: {
  hostId: string | null;
  gatewayUrl: string | null;
  label: ReactNode;
  token: SimlockTokenEntry;
  /** This environment's saved token: redacted when a literal, shown when a secret reference. */
  saved: SettingsSecretValue;
  busy: boolean;
  onChange: (token: SimlockTokenEntry) => void;
  onValidityChange: (valid: boolean) => void;
}) {
  const gt = useGT();
  const id = useId();
  const sources = useSecretSources();
  const [inputKey, setInputKey] = useState(0);
  // Emptying the field or leaving a reference returns to a saved literal, never to a saved reference.
  const savedLiteral = typeof props.saved === "string" && props.saved !== "";
  const entered =
    props.token.kind !== "new"
      ? ""
      : typeof props.token.value === "string"
        ? props.token.value.trim()
        : props.token.value;
  // A cleared field asks about the machine's own token, which a blank one falls back to.
  const check = useAtomValue(
    props.gatewayUrl === null
      ? NO_CHECK
      : deviceSimlockIdentityCheck({
          gatewayUrl: props.gatewayUrl,
          ...(entered
            ? { agentToken: entered }
            : props.token.kind === "saved" && props.hostId !== null
              ? { hostId: props.hostId }
              : {}),
        }),
  );
  const identity = AsyncResult.isSuccess(check) ? check.value : null;
  const status =
    props.gatewayUrl === null ? null : check._tag === "Initial" || check.waiting ? (
      <span className="text-muted-foreground">
        <T>Checking…</T>
      </span>
    ) : identity ? (
      <span className="text-muted-foreground">
        {identity.tokenSource === "env"
          ? gt("Using this machine's agent-device token ({signedInAs}).", {
              signedInAs: identity.signedInAs,
            })
          : gt("Accepted as {signedInAs}.", { signedInAs: identity.signedInAs })}
      </span>
    ) : AsyncResult.isFailure(check) ? (
      <span
        className={props.token.kind === "cleared" ? "text-muted-foreground" : "text-destructive"}
      >
        {failureMessage(check.cause)}
      </span>
    ) : null;
  return (
    <div className="space-y-1.5 text-sm">
      <label htmlFor={id} className="block">
        {props.label}
      </label>
      <div className="flex items-center gap-2">
        <SecretSourceInput
          key={inputKey}
          id={id}
          aria-label={gt("Agent token")}
          className="min-w-0 flex-1"
          configured={props.token.kind === "saved" && typeof props.saved === "string"}
          value={
            props.token.kind === "new"
              ? props.token.value
              : props.token.kind === "saved" && isSecretReference(props.saved)
                ? props.saved
                : ""
          }
          sources={sources}
          onValidityChange={props.onValidityChange}
          onSecretChange={(secret) =>
            props.onChange(
              secret
                ? { kind: "new", value: secret }
                : savedLiteral
                  ? { kind: "saved" }
                  : { kind: "cleared" },
            )
          }
          disabled={props.busy}
          onChange={(event) => {
            const value = event.target.value;
            // Emptying the field is not clearing the saved token; the Clear button is.
            props.onChange(
              value
                ? { kind: "new", value }
                : savedLiteral
                  ? { kind: "saved" }
                  : { kind: "cleared" },
            );
          }}
        />
        {props.token.kind !== "cleared" ? (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost-destructive"
            aria-label={gt("Clear agent token")}
            disabled={props.busy}
            onClick={() => {
              props.onChange({ kind: "cleared" });
              props.onValidityChange(true);
              setInputKey((key) => key + 1);
            }}
          >
            <XIcon className="size-3.5" />
          </Button>
        ) : null}
      </div>
      {status ? <p className="text-xs">{status}</p> : null}
    </div>
  );
}
