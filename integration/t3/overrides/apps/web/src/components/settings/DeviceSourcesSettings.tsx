import type {
  DeviceServiceState,
  EasDeviceHostConfig,
  ServerSettingsPatch,
  SimlockDeviceHostConfig,
  SshDeviceHostConfig,
} from "@t3tools/contracts/single-server";
import { AuthSettingsWriteScope } from "@t3tools/contracts/single-server";
import { T, useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { randomUUID } from "../../lib/utils";
import { device, useDeviceState } from "../../state/device";
import { readServer } from "../../state/environments";

import { server } from "../../state/server";
import { readServerScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { DeviceHostAvailability } from "../device/DeviceHostAvailability";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";

import { toastManager } from "../ui/toast";
import { DeviceHostEditor } from "./DeviceHostEditor";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";

import { EasDeviceHostEditor } from "./EasDeviceHostEditor";

import { updateDeviceHosts } from "./deviceHostsSettings.logic";
import {
  easSessionLimits,
  newEasDeviceHost,
  updateEasDeviceHosts,
} from "./easDeviceHostsSettings.logic";
import { SimlockDeviceHostEditor } from "./SimlockDeviceHostEditor";
import {
  newSimlockDeviceHost,
  planSimlockDeviceHostSave,
  simlockLeaseLimits,
  updateSimlockDeviceHosts,
  type SimlockTokenEntry,
} from "./simlockDeviceHostsSettings.logic";
import { useHostConnectionChecks } from "./useHostConnectionChecks";
type Host = SshDeviceHostConfig | EasDeviceHostConfig | SimlockDeviceHostConfig;
export function DeviceSourcesSettings(props: {
  readonly supportsEas: boolean;
  readonly supportsSimlock: boolean;
}) {
  const gt = useGT();
  const { scope, server: currentServer, connected } = useSettingsScope();
  const settings = currentServer.serverConfig?.settings;
  const { state: deviceState } = useDeviceState();
  const state: DeviceServiceState = deviceState;
  const update = useAtomCommand(server.updateSettings, { reportFailure: false });
  const list = useAtomCommand(device.list, { reportFailure: false });
  const { testConnection } = useHostConnectionChecks();
  const [editing, setEditing] = useState<{ host: Host; isNew: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const disabled = busy || !connected || scope.kind !== "server";
  const write = async (patch: ServerSettingsPatch) => {
    if (disabled || !readServerScope(AuthSettingsWriteScope)) return false;
    setBusy(true);
    const result = await update({ patch });
    setBusy(false);
    if (result._tag === "Failure") {
      toastManager.add({ type: "error", title: gt("Device host not saved") });
      return false;
    }
    setEditing(null);
    return true;
  };
  const save = async (host: Host, remove = false, token?: SimlockTokenEntry) => {
    const current = readServer().serverConfig?.settings;
    if (!current) return;
    if (host.kind === "ssh")
      return write({
        deviceHosts: updateDeviceHosts(
          current.deviceHosts,
          host,
          remove,
          editing?.host.kind === "ssh" ? editing.host : host,
        ),
      });
    if (host.kind === "eas")
      return write({
        easDeviceHosts: updateEasDeviceHosts(current.easDeviceHosts, host, remove),
      });
    if (remove)
      return write({
        simlockDeviceHosts: updateSimlockDeviceHosts(current.simlockDeviceHosts, host, true),
      });
    const plan = planSimlockDeviceHostSave(
      current.simlockDeviceHosts,
      host,
      token ?? { kind: "saved" },
    );
    if ("problem" in plan) {
      toastManager.add({
        type: "error",
        title: gt("Device host not saved"),
        description: plan.problem,
      });
      return;
    }
    return write({ simlockDeviceHosts: plan.hosts });
  };
  const hosts: Host[] = [
    ...(settings?.deviceHosts ?? []),
    ...(props.supportsEas ? (settings?.easDeviceHosts ?? []) : []),
    ...(props.supportsSimlock && settings?.simlockDeviceHostsEnabled
      ? settings.simlockDeviceHosts
      : []),
  ];
  const sourceState = (hostId: string) => {
    const status = state.hostStatuses[hostId];
    const host = state.hosts.find((candidate) => candidate.id === hostId);
    return (
      <div className="space-y-1">
        {host ? <DeviceHostAvailability platforms={host.platforms} /> : null}
        {status?.status === "failed" ? (
          <p role="alert" className="text-xs text-destructive">
            {status.detail}
          </p>
        ) : status?.status === "starting" || status?.status === "installing" ? (
          <p className="text-xs text-muted-foreground">{status.detail || gt("Starting")}</p>
        ) : null}
      </div>
    );
  };
  return (
    <SettingsSection
      id="device-sources"
      title={gt("Device sources")}
      headerAction={
        <Menu>
          <MenuTrigger
            render={<Button size="sm" variant="outline" disabled={disabled || editing !== null} />}
          >
            <PlusIcon />
            <T>Add source</T>
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem
              onClick={() =>
                setEditing({
                  host: { kind: "ssh", id: randomUUID(), label: "", target: "" },
                  isNew: true,
                })
              }
            >
              <T>Machine over SSH</T>
            </MenuItem>
            {props.supportsEas ? (
              <MenuItem
                onClick={() => setEditing({ host: newEasDeviceHost(randomUUID()), isNew: true })}
              >
                <T>Expo Simulators</T>
              </MenuItem>
            ) : null}
            {props.supportsSimlock && settings?.simlockDeviceHostsEnabled ? (
              <MenuItem
                onClick={() =>
                  setEditing({ host: newSimlockDeviceHost(randomUUID()), isNew: true })
                }
              >
                <T>Simlock pool (alpha)</T>
              </MenuItem>
            ) : null}
          </MenuPopup>
        </Menu>
      }
    >
      <SettingsRow
        title={gt("Local simulators")}
        description={gt("Simulators and emulators installed on the server.")}
        control={
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => void list({})}>
            <T>Refresh</T>
          </Button>
        }
      >
        {sourceState(state.hosts.find((host) => host.kind === "local")?.id ?? "")}
      </SettingsRow>
      {hosts.map((host) => (
        <SettingsRow
          key={host.id}
          title={host.label}
          description={
            host.kind === "ssh"
              ? host.target
              : host.kind === "eas"
                ? easSessionLimits(host)
                : simlockLeaseLimits(host)
          }
          control={
            <div className="flex flex-wrap gap-1.5">
              <Button
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={() => setEditing({ host, isNew: false })}
              >
                <T>Edit</T>
              </Button>
              {host.kind === "ssh" ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() =>
                    void testConnection(host)?.then((result) =>
                      toastManager.add({
                        type: result.status === "failed" ? "error" : "success",
                        title:
                          result.status === "failed" ? gt("Connection failed") : gt("Connected"),
                        description: result.status === "failed" ? result.error : undefined,
                      }),
                    )
                  }
                >
                  <T>Test connection</T>
                </Button>
              ) : null}
              {state.supportsHostRetry ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => void list({ retryHostId: host.id })}
                >
                  <T>Retry</T>
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost-destructive"
                disabled={disabled}
                onClick={() => void save(host, true)}
              >
                <T>Remove</T>
              </Button>
            </div>
          }
        >
          {sourceState(host.id)}
        </SettingsRow>
      ))}
      {editing?.host.kind === "ssh" ? (
        <DeviceHostEditor
          key={editing.host.id}
          host={editing.host}
          isNew={editing.isNew}
          busy={busy}
          onSave={(host) => void save(host)}
          onClose={() => setEditing(null)}
        />
      ) : editing?.host.kind === "eas" ? (
        <EasDeviceHostEditor
          key={editing.host.id}
          host={editing.host}
          isNew={editing.isNew}
          busy={busy}
          onSave={(host) => void save(host)}
          onClose={() => setEditing(null)}
        />
      ) : editing?.host.kind === "simlock" ? (
        <SimlockDeviceHostEditor
          key={editing.host.id}
          host={editing.host}
          isNew={editing.isNew}
          hosts={settings?.simlockDeviceHosts ?? []}
          busy={busy}
          onSave={(host, token) => void save(host, false, token)}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </SettingsSection>
  );
}
