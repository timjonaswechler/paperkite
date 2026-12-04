import type { SshDeviceHostConfig } from "@t3tools/contracts/single-server";
import * as Option from "effect/Option";
import { T, useGT } from "gt-react";
import { useState } from "react";
import { DeviceHostAvailability } from "../device/DeviceHostAvailability";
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
import { deviceHostConnectionKey, parseDeviceHostDraft } from "./deviceHostConnectionChecks";
import { useHostConnectionChecks } from "./useHostConnectionChecks";

const EXAMPLE_HOST_NAME = "Mac mini";
export function DeviceHostEditor({
  host,
  isNew,
  busy,
  onSave,
  onClose,
}: {
  host: SshDeviceHostConfig;
  isNew: boolean;
  busy: boolean;
  onSave: (host: SshDeviceHostConfig) => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      {/* The form owns the draft so a keystroke re-renders it, not the dialog chrome. */}
      <DialogPopup showCloseButton={!busy}>
        <DeviceHostEditorForm
          host={host}
          isNew={isNew}
          busy={busy}
          onSave={onSave}
          onClose={onClose}
        />
      </DialogPopup>
    </Dialog>
  );
}
function DeviceHostEditorForm({
  host,
  isNew,

  busy,
  onSave,
  onClose,
}: {
  host: SshDeviceHostConfig;
  isNew: boolean;

  busy: boolean;
  onSave: (host: SshDeviceHostConfig) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState(host);

  const { checks, testConnection } = useHostConnectionChecks();
  const connectionKey = deviceHostConnectionKey(draft);
  const result = checks[connectionKey];
  const checking = result?.status === "pending";
  const input = parseDeviceHostDraft({ ...draft, label: draft.label.trim() || draft.target });
  const valid = Option.isSome(input);

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (Option.isSome(input) && draft.label.trim() && !busy && !checking) onSave(input.value);
      }}
    >
      <DialogHeader>
        <DialogTitle>{isNew ? gt("Add device host") : gt("Edit device host")}</DialogTitle>
        <DialogDescription>
          <T>The server connects to the host over SSH. Hosts on the same machine are skipped.</T>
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
            disabled={busy}
            onChange={(event) => {
              const label = event.target.value;
              setDraft((current) => ({ ...current, label }));
            }}
            placeholder={EXAMPLE_HOST_NAME}
          />
        </label>
        <label className="block space-y-1.5 text-sm">
          <span>
            <T>SSH target</T>
          </span>
          <Input
            required
            value={draft.target}
            disabled={busy}
            onChange={(event) => {
              const target = event.target.value;
              setDraft((current) => ({ ...current, target }));
            }}
            placeholder={gt("user@host or SSH alias")}
          />
        </label>
        <details
          open={host.port !== undefined || host.identityFile !== undefined || undefined}
          className="text-sm"
        >
          <summary className="cursor-pointer text-muted-foreground">
            <T>SSH options</T>
          </summary>
          <div className="mt-3 grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
            <label className="block space-y-1.5">
              <span>
                <T>Identity file</T>
              </span>
              <Input
                value={draft.identityFile ?? ""}
                disabled={busy}
                onChange={(event) => {
                  const identityFile = event.target.value;
                  setDraft((current) => {
                    const { identityFile: _, ...rest } = current;
                    return identityFile ? { ...rest, identityFile } : rest;
                  });
                }}
                placeholder={gt("SSH config default")}
              />
            </label>
            <label className="block space-y-1.5">
              <span>
                <T>Port</T>
              </span>
              <Input
                type="number"
                min={1}
                max={65535}
                value={draft.port ?? ""}
                disabled={busy}
                onChange={(event) => {
                  const port = event.target.value;
                  setDraft((current) => {
                    const { port: _, ...rest } = current;
                    return port ? { ...rest, port: Number(port) } : rest;
                  });
                }}
                placeholder={gt("Default", { $context: "uses the default SSH port" })}
              />
            </label>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            <T>Optional. Resolved separately on each environment.</T>
          </p>
        </details>
        <div className="space-y-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || checking || !valid}
            onClick={() => {
              if (Option.isSome(input)) void testConnection(input.value);
            }}
          >
            <T>Test connection</T>
          </Button>
          {result?.status === "pending" ? (
            <Spinner size="xs" />
          ) : result?.status === "connected" ? (
            <DeviceHostAvailability platforms={result.platforms} />
          ) : result?.status === "local" ? (
            <p className="text-xs text-muted-foreground">
              <T>Already available locally</T>
            </p>
          ) : result?.status === "failed" ? (
            <p role="alert" className="text-xs text-destructive">
              {result.error}
            </p>
          ) : null}
        </div>
      </DialogPanel>
      <DialogFooter>
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" disabled={busy || checking || !valid || !draft.label.trim()}>
          {busy ? <Spinner size="xs" /> : null} <T>Save host</T>
        </Button>
      </DialogFooter>
    </form>
  );
}
