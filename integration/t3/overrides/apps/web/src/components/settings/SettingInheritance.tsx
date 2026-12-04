import {
  DEFAULT_SERVER_SETTINGS,
  PROJECT_FILE_BACKED_SETTINGS,
  type ProjectFileBackedSettingKey,
  type ServerSettings,
} from "@t3tools/contracts/single-server";

import * as Equal from "effect/Equal";
import { msg, T, useGT, useMessages } from "gt-react";
import { CheckIcon, LayersIcon } from "lucide-react";
import { m, type MessageResolver } from "../../i18n/messages";
import { cn } from "../../lib/utils";
import type { ServerPresentation } from "../../state/environments";
import { Button, InlineButton } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { ProjectOverrideEntry, ScopedSettingsTarget } from "./scopedSettings";
import { isProjectScopedSettingKey } from "./scopedSettings";

interface InheritanceLayer {
  readonly key: "project" | "environment" | "t3.json" | "built-in";
  readonly label: string;
  readonly value: string;
  readonly effective: boolean;
  readonly set: boolean;
}
const BACKGROUND_ACTIVITY_PROFILE_LABELS: Record<string, string> = {
  balanced: msg("Balanced"),
  performance: msg("Performance"),
  "battery-saver": msg("Battery saver"),
  custom: msg("Advanced", { $context: "background activity power profile" }),
};
function formatValue(
  key: keyof ServerSettings,
  value: unknown,
  resolve: MessageResolver = m,
): string {
  if (value === null || value === undefined) {
    if (key === "sidebarAutoSettleAfterDays") return resolve(msg("Never"));
    if (key === "defaultModelSelection") return resolve(msg("Automatic"));
    return resolve(msg("Not set"));
  }
  if (typeof value === "boolean") {
    return value
      ? resolve(msg("On", { $context: "setting value" }))
      : resolve(msg("Off", { $context: "setting value" }));
  }
  if (typeof value === "number") {
    return key === "sidebarAutoSettleAfterDays"
      ? resolve(msg("{count, plural, one {{count} day} other {{count} days}}", { count: value }))
      : String(value);
  }
  if (typeof value === "string") {
    return value === "" ? resolve(msg("Empty")) : value;
  }
  if (Array.isArray(value)) {
    return resolve(
      msg("{count, plural, one {{count} item} other {{count} items}}", { count: value.length }),
    );
  }
  if (typeof value === "object") {
    if (key === "backgroundActivity" && "profile" in value && typeof value.profile === "string") {
      const label = BACKGROUND_ACTIVITY_PROFILE_LABELS[value.profile];
      return label ? resolve(label) : value.profile;
    }
    if ("model" in value && typeof value.model === "string") return value.model;
    if ("mode" in value && typeof value.mode === "string") {
      return value.mode;
    }
  }
  return resolve(msg("Custom", { $context: "setting value" }));
}
/** Matches resolveProjectSettings order. */
export function settingInheritanceLayers(
  target: ScopedSettingsTarget,
  environmentSettings: ServerSettings,
  key: keyof ServerSettings,
  resolve: MessageResolver = m,
): readonly InheritanceLayer[] {
  const environmentValue = environmentSettings[key];
  const source = isProjectScopedSettingKey(key) ? target.sources[key] : "environment";
  const environmentSet = !Equal.equals(environmentValue, DEFAULT_SERVER_SETTINGS[key]);
  const fileBacked = isProjectFileBackedSettingKey(key);
  const layers: InheritanceLayer[] = [];
  if (target.projectId !== null && isProjectScopedSettingKey(key)) {
    layers.push({
      key: "project",
      label: resolve(msg("Project")),
      value:
        source === "project"
          ? formatValue(key, target.settings[key], resolve)
          : resolve(msg("Inherits")),
      effective: source === "project",
      set: source === "project",
    });
  }
  layers.push({
    key: "environment",
    label: target.label,
    value: environmentSet ? formatValue(key, environmentValue, resolve) : resolve(msg("Inherits")),
    effective: source === "environment" && environmentSet,
    set: environmentSet,
  });
  if (fileBacked && target.projectId !== null) {
    layers.push({
      key: "t3.json",
      label: "t3.json",
      value:
        source === "t3.json"
          ? formatValue(key, target.settings[key], resolve)
          : resolve(msg("Inherits")),
      effective: source === "t3.json",
      set: source === "t3.json",
    });
  }
  // File-backed defaults come from the resolver, not the schema's decoded null.
  const builtIn = fileBacked
    ? PROJECT_FILE_BACKED_SETTINGS[key].builtIn
    : DEFAULT_SERVER_SETTINGS[key];
  layers.push({
    key: "built-in",
    label: resolve(msg("Default", { $context: "built-in default value" })),
    value: formatValue(key, builtIn, resolve),
    effective: source === "environment" && !environmentSet,
    set: true,
  });
  return layers;
}
function isProjectFileBackedSettingKey(
  key: keyof ServerSettings,
): key is ProjectFileBackedSettingKey {
  return Object.hasOwn(PROJECT_FILE_BACKED_SETTINGS, key);
}
export type SettingInheritanceState =
  | "default"
  | "environment"
  | "inherited"
  | "overridden"
  | "mixed";
export interface SettingOverridingProject extends ProjectOverrideEntry {
  readonly label: string;
  readonly open: () => void;
}
export function SettingInheritance({
  state,
  summary,
  target,
  server,
  keys,
  overridingProjects = [],
  onClearOverrides,
}: {
  state: SettingInheritanceState;
  summary: string;
  target: ScopedSettingsTarget | null;
  server: ServerPresentation;
  keys: readonly (keyof ServerSettings)[];
  overridingProjects?: readonly SettingOverridingProject[];
  onClearOverrides?: (entries: readonly ProjectOverrideEntry[]) => void;
}) {
  const messages = useMessages();
  const gt = useGT();

  const key = keys[0];
  const settings = server.serverConfig?.settings;
  if (!key || !settings || !target) return null;
  const overriding = overridingProjects;
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={gt("{overrideSummary}. Show where this value comes from", {
                    overrideSummary: summary,
                  })}
                />
              }
            />
          }
        >
          <LayersIcon
            className={cn(
              "size-3",
              state === "overridden" && "text-primary",
              state === "mixed" && "text-warning",
            )}
          />
        </TooltipTrigger>
        <TooltipPopup side="top">{summary}</TooltipPopup>
      </Tooltip>
      <PopoverPopup align="start" width="md" padding="none">
        <div className="divide-y divide-border/60">
          {
            <section key={target.projectId ?? ""} className="px-3 py-2.5">
              <ol role="list" className="text-sm">
                {settingInheritanceLayers(target, settings, key, messages).map((layer) => (
                  <li
                    key={layer.key}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-md px-2 py-1",
                      layer.effective && "bg-foreground/[0.06]",
                    )}
                  >
                    <span>{layer.key === "environment" ? gt("Defaults") : layer.label}</span>
                    <span className="flex items-center gap-1.5 tabular-nums">
                      {layer.value}
                      {layer.effective ? (
                        <CheckIcon aria-hidden className="size-3.5 shrink-0 text-primary" />
                      ) : null}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          }
          {overriding.length > 0 ? (
            <section className="px-3 py-2.5">
              <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <T>Overridden by</T>
                {onClearOverrides ? (
                  <InlineButton onClick={() => onClearOverrides(overriding)}>
                    {overriding.length === 1 ? gt("Reset it") : gt("Reset all")}
                  </InlineButton>
                ) : null}
              </div>
              <ul role="list" className="mt-1 space-y-1">
                {overriding.map((project) => (
                  <li key={project.projectId}>
                    <InlineButton onClick={project.open}>{project.label}</InlineButton>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
