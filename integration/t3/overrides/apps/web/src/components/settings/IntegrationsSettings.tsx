import { squashAtomCommandFailure } from "@t3tools/client-runtime/single-server/state/runtime";
import {
  AuthSettingsWriteScope,
  BROWSER_CUSTOM_SEARCH_URL_MAX_LENGTH,
  BROWSER_PROFILE_MAX_COUNT,
  BROWSER_PROFILE_NAME_MAX_LENGTH,
  BROWSER_RECORDING_FRAME_RATES,
  BrowserImportFailureReason,
  BrowserSearchEngine,
  DEFAULT_BROWSER_AUTO_SHOW_FLOATING_PREVIEW,
  DEFAULT_BROWSER_LINK_TARGET,
  DEFAULT_BROWSER_PROFILE_ID,
  DEFAULT_BROWSER_RECORDING_FRAME_RATE,
  DEFAULT_BROWSER_SEARCH_ENGINE,
  DEFAULT_BROWSER_VIEWPORT,
  DEFAULT_PREVIEW_APPEARANCE,
  DEFAULT_PREVIEW_ZOOM_FACTOR,
  DEFAULT_SERVER_SETTINGS,
  FILL_PREVIEW_VIEWPORT,
  findBrowserProfile,
  isBuiltInBrowserProfileId,
  PREVIEW_VIEWPORT_MAX_AREA,
  PREVIEW_VIEWPORT_MAX_DIMENSION,
  PREVIEW_VIEWPORT_MIN_DIMENSION,
  PREVIEW_ZOOM_LEVELS,
  resolveBrowserProfiles,
  type BrowserLinkTarget,
  type BrowserProfile,
  type DeviceServiceState,
  type PreviewAppearancePreference,
  type PreviewViewportSetting,
} from "@t3tools/contracts/single-server";

import { isValidSearchUrlTemplate } from "@t3tools/shared/preview";
import { PREVIEW_VIEWPORT_PRESETS } from "@t3tools/shared/previewViewport";

import { msg, T, useGT, useMessages, Var } from "gt-react";
import { MoreVertical, Plus as PlusIcon } from "lucide-react";
import { useState } from "react";
import { ScreenRotationIcon } from "~/browser/ScreenRotationIcon";
import {
  AgentDeviceSetupStatus,
  deviceHubReadiness,
  DeviceHubSetupStatus,
} from "~/components/device/DeviceSetup";
import {
  getClientSettings,
  useClientSettings,
  useClientSettingsHydrated,
  useUpdatePrimarySettings,
} from "~/hooks/useSettings";
import { cn, randomUUID } from "~/lib/utils";
import { device, useDeviceState } from "~/state/device";
import { useServer } from "~/state/environments";
import { preview } from "~/state/preview";
import { formatServerQueryError } from "~/state/query";
import { readServerScope, useServerScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

import { isElectron } from "../../env";
import { m as resolveNow, type MessageResolver } from "../../i18n/messages";
import { DeviceHostUpdates } from "../device/DeviceHostUpdates";
import { DeviceToolVersions } from "../device/DeviceToolVersions";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { DraftInput } from "../ui/draft-input";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { NumberField, NumberFieldGroup, NumberFieldInput } from "../ui/number-field";
import {
  Select,
  SelectGroup,
  SelectGroupLabel,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { AdvancedSettings } from "./AdvancedSettings";
import { DeviceSourcesSettings } from "./DeviceSourcesSettings";
import { ScopedSwitch } from "./ScopedSwitch";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
  SettingsUnavailableGroup,
} from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";
const FILL_VALUE = "fill";
const RESPONSIVE_VALUE = "responsive";
export interface ServerProfileData {
  readonly available: boolean;
  readonly clear: (profileId: string) => Promise<void>;
}
export async function clearBrowserProfileData(
  profileId: string,
  server: ServerProfileData,
): Promise<void> {
  if (!server.available)
    throw new Error(resolveNow(msg("Browser profile data is not available to clear.")));
  await server.clear(profileId);
}

const RESPONSIVE_SEED_SIZE = { width: 1280, height: 800 } as const;
const NO_GROUPING: Intl.NumberFormatOptions = { useGrouping: false };
const APPEARANCE_LABELS: Readonly<Record<PreviewAppearancePreference, string>> = {
  system: msg("System", { $context: "appearance follows the system" }),
  light: msg("Light", { $context: "appearance" }),
  dark: msg("Dark", { $context: "appearance" }),
};
const zoomLabel = (zoomFactor: number) => `${Math.round(zoomFactor * 100)}%`;
export const importFailureReason = (cause: unknown): BrowserImportFailureReason => {
  const message = String(
    (
      cause as
        | {
            message?: unknown;
          }
        | undefined
    )?.message ?? "",
  );
  return (
    BrowserImportFailureReason.literals.find((reason) => message.includes(`failed: ${reason}.`)) ??
    "readFailed"
  );
};
/**
 * The desktop's refusal when the machine's managed policy forbids cookie import. IPC wraps the
 * message in its own prefixes, so the sentence is matched on the contract's wording.
 */
export const importPolicyRefusal = (cause: unknown): string | undefined => {
  const message = String(
    (
      cause as
        | {
            message?: unknown;
          }
        | undefined
    )?.message ?? "",
  );
  return (
    /The managed policy at .* importing browser cookies is not allowed\./u.exec(message)?.[0] ??
    /(?:^|: )([^:]*'s policy does not allow importing browser cookies\.)/u.exec(message)?.[1]
  );
};

const viewportSelectValue = (viewport: PreviewViewportSetting): string => {
  if (viewport._tag === "fill") return FILL_VALUE;
  if (
    viewport._tag === "preset" &&
    PREVIEW_VIEWPORT_PRESETS.some((preset) => preset.id === viewport.presetId)
  ) {
    return viewport.presetId;
  }
  return RESPONSIVE_VALUE;
};
/** Inline options lack an items map; bare SelectValue would display the stored fill token. */
const viewportSelectLabel = (
  viewport: PreviewViewportSetting,
  resolve: MessageResolver,
): string => {
  const value = viewportSelectValue(viewport);
  if (value === FILL_VALUE) return resolve(msg("Fill panel"));
  if (value === RESPONSIVE_VALUE) return resolve(msg("Responsive"));
  return (
    PREVIEW_VIEWPORT_PRESETS.find((preset) => preset.id === value)?.label ??
    resolve(msg("Responsive"))
  );
};
const isValidDimension = (value: number) =>
  Number.isInteger(value) &&
  value >= PREVIEW_VIEWPORT_MIN_DIMENSION &&
  value <= PREVIEW_VIEWPORT_MAX_DIMENSION;
const rotateViewport = (
  viewport: Exclude<
    PreviewViewportSetting,
    {
      readonly _tag: "fill";
    }
  >,
): PreviewViewportSetting => ({
  ...viewport,
  width: viewport.height,
  height: viewport.width,
});
function BrowserViewportSetting({ disabled }: { readonly disabled: boolean }) {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const viewport = useClientSettings((settings) => settings.browserDefaultViewport);
  const updateSettings = useUpdateScopedSettings();
  const sized = viewport._tag === "fill" ? null : viewport;
  const presentedSize = {
    width: sized?.width ?? RESPONSIVE_SEED_SIZE.width,
    height: sized?.height ?? RESPONSIVE_SEED_SIZE.height,
  };
  const selectViewport = (value: string | null) => {
    if (value === FILL_VALUE) {
      updateSettings({ browserDefaultViewport: FILL_PREVIEW_VIEWPORT });
      return;
    }
    if (value === RESPONSIVE_VALUE) {
      updateSettings({
        browserDefaultViewport: {
          _tag: "freeform",
          width: sized?.width ?? RESPONSIVE_SEED_SIZE.width,
          height: sized?.height ?? RESPONSIVE_SEED_SIZE.height,
        },
      });
      return;
    }
    const preset = PREVIEW_VIEWPORT_PRESETS.find((candidate) => candidate.id === value);
    if (!preset) return;
    updateSettings({
      browserDefaultViewport: {
        _tag: "preset",
        width: preset.width,
        height: preset.height,
        presetId: preset.id,
      },
    });
  };
  // Commit on blur to avoid persisting valid intermediate dimensions and rewriting settings per keystroke.
  const commitDimension = (axis: "width" | "height", value: number | null) => {
    if (value === null || !isValidDimension(value)) return;
    const next = { ...presentedSize, [axis]: value };
    if (next.width * next.height > PREVIEW_VIEWPORT_MAX_AREA) return;
    if (sized && next.width === sized.width && next.height === sized.height) return;
    updateSettings({ browserDefaultViewport: { _tag: "freeform", ...next } });
  };
  return (
    <SettingsRow
      {...searchableSetting("browser-default-viewport")}
      devicePreference
      description={gt(
        "Tab size for you and agents. Fill fits the panel; other sizes show the device toolbar.",
      )}
      resetAction={
        !disabled && viewport._tag !== DEFAULT_BROWSER_VIEWPORT._tag ? (
          <SettingResetButton
            ariaLabel={gt("Reset default browser viewport to default")}
            onClick={() => updateSettings({ browserDefaultViewport: DEFAULT_BROWSER_VIEWPORT })}
          />
        ) : null
      }
      control={
        <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
          <Select
            value={viewportSelectValue(viewport)}
            onValueChange={selectViewport}
            disabled={disabled}
          >
            <SelectTrigger
              size="sm"
              className="w-full min-w-0 sm:w-44"
              aria-label={gt("Default browser viewport")}
            >
              <SelectValue>{viewportSelectLabel(viewport, m)}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              <SelectItem value={FILL_VALUE}>
                <T>Fill panel</T>
              </SelectItem>
              <SelectItem value={RESPONSIVE_VALUE}>
                <T>Responsive</T>
              </SelectItem>
              <SelectGroup>
                <SelectGroupLabel>
                  {gt("Standard", { $context: "standard viewport sizes" })}
                </SelectGroupLabel>
                {PREVIEW_VIEWPORT_PRESETS.map((preset) => (
                  <SelectItem key={preset.id} value={preset.id}>
                    <span className="flex w-full items-center justify-between gap-5">
                      <span>{preset.label}</span>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {preset.detail}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectPopup>
          </Select>

          {sized ? (
            <div className="flex min-w-0 items-center gap-1">
              <NumberField
                value={presentedSize.width}
                min={PREVIEW_VIEWPORT_MIN_DIMENSION}
                max={PREVIEW_VIEWPORT_MAX_DIMENSION}
                disabled={disabled}
                format={NO_GROUPING}
                size="sm"
                className="w-20"
                onValueCommitted={(value) => commitDimension("width", value)}
              >
                <NumberFieldGroup>
                  <NumberFieldInput aria-label={gt("Default viewport width")} />
                </NumberFieldGroup>
              </NumberField>
              <span className="text-xs text-muted-foreground">×</span>
              <NumberField
                value={presentedSize.height}
                min={PREVIEW_VIEWPORT_MIN_DIMENSION}
                max={PREVIEW_VIEWPORT_MAX_DIMENSION}
                disabled={disabled}
                format={NO_GROUPING}
                size="sm"
                className="w-20"
                onValueCommitted={(value) => commitDimension("height", value)}
              >
                <NumberFieldGroup>
                  <NumberFieldInput aria-label={gt("Default viewport height")} />
                </NumberFieldGroup>
              </NumberField>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      size="icon-sm"
                      variant="ghost-muted"
                      disabled={disabled}
                      aria-label={
                        presentedSize.height >= presentedSize.width
                          ? gt("Rotate to landscape")
                          : gt("Rotate to portrait")
                      }
                      onClick={() =>
                        updateSettings({ browserDefaultViewport: rotateViewport(sized) })
                      }
                    >
                      <ScreenRotationIcon />
                    </Button>
                  }
                />
                <TooltipPopup side="top">
                  <T>Rotate</T>
                </TooltipPopup>
              </Tooltip>
            </div>
          ) : null}
        </div>
      }
    />
  );
}
function BrowserZoomSetting({ disabled }: { readonly disabled: boolean }) {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const zoomFactor = useClientSettings((settings) => settings.browserDefaultZoomFactor);
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      {...searchableSetting("browser-default-zoom")}
      devicePreference
      description={gt("Page zoom applied to new browser tabs.")}
      resetAction={
        !disabled && zoomFactor !== DEFAULT_PREVIEW_ZOOM_FACTOR ? (
          <SettingResetButton
            ariaLabel={gt("Reset default browser zoom to default")}
            onClick={() =>
              updateSettings({ browserDefaultZoomFactor: DEFAULT_PREVIEW_ZOOM_FACTOR })
            }
          />
        ) : null
      }
      control={
        <Select
          disabled={disabled}
          value={String(zoomFactor)}
          onValueChange={(value) => {
            const next = PREVIEW_ZOOM_LEVELS.find((level) => String(level) === value);
            if (next !== undefined) updateSettings({ browserDefaultZoomFactor: next });
          }}
        >
          <SelectTrigger
            size="sm"
            className="w-full sm:w-40"
            aria-label={gt("Default browser zoom")}
          >
            <SelectValue>{zoomLabel(zoomFactor)}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {PREVIEW_ZOOM_LEVELS.map((level) => (
              <SelectItem hideIndicator key={level} value={String(level)}>
                {zoomLabel(level)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
function BrowserAppearanceSetting({ disabled }: { readonly disabled: boolean }) {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const appearance = useClientSettings((settings) => settings.browserDefaultAppearance);
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      {...searchableSetting("browser-default-appearance")}
      devicePreference
      description={gt("The color scheme pages are told to prefer. System follows your OS setting.")}
      resetAction={
        !disabled && appearance !== DEFAULT_PREVIEW_APPEARANCE ? (
          <SettingResetButton
            ariaLabel={gt("Reset default browser appearance to default")}
            onClick={() => updateSettings({ browserDefaultAppearance: DEFAULT_PREVIEW_APPEARANCE })}
          />
        ) : null
      }
      control={
        <Select
          disabled={disabled}
          value={appearance}
          onValueChange={(value) => {
            if (value === "system" || value === "light" || value === "dark") {
              updateSettings({ browserDefaultAppearance: value });
            }
          }}
        >
          <SelectTrigger
            size="sm"
            className="w-full sm:w-40"
            aria-label={gt("Default browser appearance")}
          >
            <SelectValue>{m(APPEARANCE_LABELS[appearance])}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {Object.entries(APPEARANCE_LABELS).map(([value, label]) => (
              <SelectItem hideIndicator key={value} value={value}>
                {m(label)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
function BrowserRecordingInputSettings({ disabled }: { readonly disabled: boolean }) {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const showKeys = useClientSettings((settings) => settings.browserRecordingShowKeyPresses);
  const showMouse = useClientSettings((settings) => settings.browserRecordingShowMousePresses);
  const updateSettings = useUpdateScopedSettings();
  return (
    <>
      <SettingsRow
        {...searchableSetting("browser-recording-key-presses")}
        devicePreference
        description={gt(
          "Show pressed keys and shortcuts in new recordings. Password fields are excluded.",
        )}
        control={
          <Switch
            disabled={disabled}
            checked={showKeys}
            aria-label={gt("Show key presses in recordings")}
            onCheckedChange={(checked) =>
              updateSettings({ browserRecordingShowKeyPresses: Boolean(checked) })
            }
          />
        }
      />
      <SettingsRow
        {...searchableSetting("browser-recording-mouse-presses")}
        devicePreference
        description={gt("Highlight mouse presses and held buttons in new recordings.")}
        control={
          <Switch
            disabled={disabled}
            checked={showMouse}
            aria-label={gt("Show mouse presses in recordings")}
            onCheckedChange={(checked) =>
              updateSettings({ browserRecordingShowMousePresses: Boolean(checked) })
            }
          />
        }
      />
    </>
  );
}
function BrowserRecordingFrameRateSetting({ disabled }: { readonly disabled: boolean }) {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const frameRate = useClientSettings((settings) => settings.browserRecordingFrameRate);
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      {...searchableSetting("browser-recording-frame-rate")}
      devicePreference
      description={gt("Maximum recording rate. 30 fps saves CPU and storage; 60 fps is smoother.")}
      resetAction={
        !disabled && frameRate !== DEFAULT_BROWSER_RECORDING_FRAME_RATE ? (
          <SettingResetButton
            ariaLabel={gt("Reset browser recording frame rate to default")}
            onClick={() =>
              updateSettings({
                browserRecordingFrameRate: DEFAULT_BROWSER_RECORDING_FRAME_RATE,
              })
            }
          />
        ) : null
      }
      control={
        <Select
          disabled={disabled}
          value={String(frameRate)}
          onValueChange={(value) => {
            const next = BROWSER_RECORDING_FRAME_RATES.find((rate) => String(rate) === value);
            if (next !== undefined) {
              updateSettings({ browserRecordingFrameRate: next });
            }
          }}
        >
          <SelectTrigger
            size="sm"
            className="w-full sm:w-40"
            aria-label={gt("Browser recording frame rate")}
          >
            <SelectValue>{frameRate} fps</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {BROWSER_RECORDING_FRAME_RATES.map((rate) => (
              <SelectItem hideIndicator key={rate} value={String(rate)}>
                {rate} fps
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
const LINK_TARGET_LABELS: Readonly<Record<BrowserLinkTarget, string>> = {
  system: msg("Your default browser"),
  app: "T3 Code",
};
function BrowserLinkTargetSetting({ disabled }: { readonly disabled: boolean }) {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const linkTarget = useClientSettings((settings) => settings.browserLinkTarget);
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      {...searchableSetting("browser-link-target")}
      devicePreference
      description={gt(
        "Where links in the chat and terminal open. Hold ⌘ or Ctrl while clicking a link to open it in your default browser either way.",
      )}
      resetAction={
        !disabled && linkTarget !== DEFAULT_BROWSER_LINK_TARGET ? (
          <SettingResetButton
            ariaLabel={gt("Reset link target to default")}
            onClick={() => updateSettings({ browserLinkTarget: DEFAULT_BROWSER_LINK_TARGET })}
          />
        ) : null
      }
      control={
        <Select
          disabled={disabled}
          value={linkTarget}
          onValueChange={(value) => {
            if (value === "system" || value === "app") {
              updateSettings({ browserLinkTarget: value });
            }
          }}
        >
          <SelectTrigger size="sm" className="w-full sm:w-40" aria-label={gt("Open links in")}>
            <SelectValue>{m(LINK_TARGET_LABELS[linkTarget])}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {(Object.keys(LINK_TARGET_LABELS) as ReadonlyArray<BrowserLinkTarget>).map((target) => (
              <SelectItem hideIndicator key={target} value={target}>
                {m(LINK_TARGET_LABELS[target])}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    />
  );
}
const SEARCH_ENGINE_LABELS: Readonly<Record<BrowserSearchEngine, string>> = {
  duckduckgo: "DuckDuckGo",
  google: "Google",
  bing: "Bing",
  brave: "Brave Search",
  kagi: "Kagi",
  ecosia: "Ecosia",
  custom: msg("Custom", { $context: "custom search engine" }),
};
function BrowserSearchEngineSetting() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const m = useMessages();
  const engine = useClientSettings((settings) => settings.browserSearchEngine);
  const customUrl = useClientSettings((settings) => settings.browserCustomSearchUrl);
  const updateSettings = useUpdateScopedSettings();
  return (
    <>
      <SettingsRow
        {...searchableSetting("browser-search-engine")}
        devicePreference
        description={gt("What the address bar searches when you type something that isn't a URL.")}
        resetAction={
          engine !== DEFAULT_BROWSER_SEARCH_ENGINE || customUrl !== "" ? (
            <SettingResetButton
              ariaLabel={gt("Reset search engine to default")}
              onClick={() =>
                updateSettings({
                  browserSearchEngine: DEFAULT_BROWSER_SEARCH_ENGINE,
                  browserCustomSearchUrl: "",
                })
              }
            />
          ) : null
        }
        control={
          <Select
            value={engine}
            onValueChange={(value) => {
              const next = BrowserSearchEngine.literals.find((literal) => literal === value);
              if (next !== undefined) {
                updateSettings({ browserSearchEngine: next });
              }
            }}
          >
            <SelectTrigger size="sm" className="w-full sm:w-40" aria-label={gt("Search engine")}>
              <SelectValue>{m(SEARCH_ENGINE_LABELS[engine])}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {BrowserSearchEngine.literals.map((literal) => (
                <SelectItem hideIndicator key={literal} value={literal}>
                  {m(SEARCH_ENGINE_LABELS[literal])}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      {engine === "custom" ? (
        <SettingsRow
          title={gt("Custom search URL")}
          devicePreference
          description={gt("Use %s where the search terms go.")}
          status={
            isValidSearchUrlTemplate(customUrl)
              ? undefined
              : gt("Enter an http or https URL containing %s. Searches use DuckDuckGo until then.")
          }
          control={
            <DraftInput
              nativeInput
              size="sm"
              className="w-full sm:w-64"
              aria-label={gt("Custom search URL")}
              placeholder="https://example.com/search?q=%s"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={BROWSER_CUSTOM_SEARCH_URL_MAX_LENGTH}
              value={customUrl}
              onCommit={(next) => updateSettings({ browserCustomSearchUrl: next.trim() })}
            />
          }
        />
      ) : null}
    </>
  );
}
function DeviceIntegrationSettings() {
  const gt = useGT();
  const { search } = useSettingsScope();
  const settings = useScopedSettings();
  const { state } = useDeviceState();
  return (
    <>
      <SettingsSection id="devices" title={gt("Devices")}>
        <DeviceIntegrationControls
          key={JSON.stringify(search)}
          enabled={settings.enableDeviceSupport}
          agentAccessEnabled={settings.enableAgentDeviceAccess}
        />
      </SettingsSection>
      <DeviceSourcesSettings
        supportsEas={state.supportsEasHosts === true}
        supportsSimlock={state.supportsSimlockHosts === true}
      />
    </>
  );
}
function DeviceIntegrationControls({
  enabled,
  agentAccessEnabled,
}: {
  enabled: boolean;
  agentAccessEnabled: boolean;
}) {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const canConfigure = useServerScope(AuthSettingsWriteScope);
  const { state: deviceState, loaded } = useDeviceState();
  const state: DeviceServiceState = deviceState;
  const { scope, server: currentServer, connected } = useSettingsScope();
  const updateSettings = useUpdateScopedSettings();
  const projectScope = scope.kind === "project";
  const anyHubEnabled = currentServer.serverConfig?.settings.enableDeviceSupport === true;
  const configure = useAtomCommand(device.configure, { reportFailure: false });
  const list = useAtomCommand(device.list, { reportFailure: false });
  const [pending, setPending] = useState<
    "hub" | "check" | "agent" | "update-hub" | "update-agent" | null
  >(null);
  const { busy } = deviceHubReadiness(state);
  const update = async (
    kind: NonNullable<typeof pending>,
    input: {
      enabled?: boolean;
      agentAccessEnabled?: boolean;
    },
  ) => {
    if (!readServerScope(AuthSettingsWriteScope)) return;
    setPending(kind);
    const result = await configure({
      ...input,
      ...(input.enabled ? { onboardingCompleted: true } : {}),
    });
    setPending(null);
    if (result._tag === "Failure")
      toastManager.add({
        type: "error",
        title: gt("Device settings not saved"),
        description: formatServerQueryError(result.cause),
      });
  };
  const [updateError, setUpdateError] = useState<{
    tool: "hub" | "agent";
    message: string;
  } | null>(null);
  const localTools = state.hosts.find((host) => host.kind === "local")?.tools;
  const versionActions = (tool: "hub" | "agent") => {
    const version = localTools?.[tool];
    const needsUpdate = version && !version.installedVersions.includes(version.requiredVersion);
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {state.supportsToolUpdate && needsUpdate ? (
            <Button
              size="sm"
              disabled={!connected || pending !== null || busy}
              onClick={() => {
                if (!connected) return;
                setUpdateError(null);
                setPending(`update-${tool}`);
                void list({ updateTool: tool })
                  .then((result) => {
                    if (result._tag === "Failure")
                      setUpdateError({ tool, message: formatServerQueryError(result.cause) });
                  })
                  .finally(() => setPending(null));
              }}
            >
              {pending === `update-${tool}` ? gt("Updating…") : gt("Update", { $context: "verb" })}
            </Button>
          ) : null}
          {state.supportsToolInspection ? (
            <Button
              size="sm"
              variant="outline"
              disabled={!connected || pending !== null || busy}
              onClick={() => {
                if (!connected) return;
                setPending("check");
                void list({ inspectOnly: true }).finally(() => setPending(null));
              }}
            >
              {pending === "check" ? gt("Checking…") : gt("Check versions")}
            </Button>
          ) : null}
        </div>
        {updateError?.tool === tool ? (
          <p role="alert" className="text-xs text-destructive">
            {updateError.message}
          </p>
        ) : null}
      </div>
    );
  };
  return (
    <>
      <SettingsRow
        {...searchableSetting("device-hub")}
        serverScoped
        settingKeys={["enableDeviceSupport"]}
        description={
          <T>
            Open simulators and emulators in the Device panel. Hub:{" "}
            <DeviceToolVersions
              action={versionActions("hub")}
              kind="hub"
              tools={state.hosts.find((host) => host.kind === "local")?.tools}
            />
          </T>
        }
        control={
          <>
            {pending === "hub" ? <DeviceHubSetupStatus state={state} pending compact /> : null}
            <ScopedSwitch
              settingKeys={["enableDeviceSupport"]}
              checked={enabled}
              disabled={
                !canConfigure || projectScope || !loaded || !connected || busy || pending !== null
              }
              aria-label={gt("Device hub")}
              onCheckedChange={(checked) =>
                void update("hub", {
                  enabled: Boolean(checked),
                  ...(checked ? {} : { agentAccessEnabled: false }),
                })
              }
            />
          </>
        }
      />
      <SettingsRow
        {...searchableSetting("agent-device-access")}
        serverScoped
        settingKeys={["enableAgentDeviceAccess"]}
        description={
          <T>
            New agent sessions can open and drive these devices. agent-device:{" "}
            <DeviceToolVersions
              action={versionActions("agent")}
              kind="agent"
              tools={state.hosts.find((host) => host.kind === "local")?.tools}
            />
          </T>
        }
        control={
          <>
            {pending === "agent" ? <AgentDeviceSetupStatus state={state} pending compact /> : null}
            <ScopedSwitch
              settingKeys={["enableAgentDeviceAccess"]}
              checked={agentAccessEnabled}
              disabled={
                !canConfigure ||
                !connected ||
                (!projectScope && (!loaded || !anyHubEnabled || busy)) ||
                pending !== null
              }
              aria-label={gt("Agent device access")}
              onCheckedChange={(checked) =>
                projectScope
                  ? updateSettings({ enableAgentDeviceAccess: Boolean(checked) })
                  : void update("agent", { agentAccessEnabled: Boolean(checked) })
              }
            />
          </>
        }
      />
      {connected ? (
        <DeviceHostUpdates
          state={{ ...state, hosts: state.hosts.filter((host) => host.kind === "local") }}
        />
      ) : null}
    </>
  );
}
function AgentBrowserAccessSetting() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const { scope } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const isProjectScope = scope.kind === "project";
  return (
    <SettingsRow
      serverScoped
      settingKeys={["enableAgentBrowserAccess"]}
      {...searchableSetting("agent-browser-access")}
      description={
        isProjectScope
          ? gt(
              "Allow agents in this project to use the shared browser. Applies when the agent session next starts.",
            )
          : gt("Allow agents to use the shared browser. Projects can override it.")
      }
      resetAction={
        settings.enableAgentBrowserAccess !== DEFAULT_SERVER_SETTINGS.enableAgentBrowserAccess ? (
          <SettingResetButton
            ariaLabel={gt("Reset default browser access to default")}
            onClick={() =>
              updateSettings({
                enableAgentBrowserAccess: DEFAULT_SERVER_SETTINGS.enableAgentBrowserAccess,
              })
            }
          />
        ) : null
      }
      control={
        <ScopedSwitch
          settingKeys={["enableAgentBrowserAccess"]}
          aria-label={gt("Agent browser access")}
          checked={settings.enableAgentBrowserAccess}
          onCheckedChange={(enabled) => updateSettings({ enableAgentBrowserAccess: enabled })}
        />
      }
    />
  );
}
function BrowserAutoShowFloatingPreviewSetting({ disabled }: { readonly disabled: boolean }) {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const autoShow = useClientSettings((settings) => settings.browserAutoShowFloatingPreview);
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      {...searchableSetting("browser-auto-show-floating-preview")}
      devicePreference
      description={gt(
        "Show the floating preview when an agent opens a browser or device unless the agent says otherwise.",
      )}
      resetAction={
        !disabled && autoShow !== DEFAULT_BROWSER_AUTO_SHOW_FLOATING_PREVIEW ? (
          <SettingResetButton
            ariaLabel={gt("Reset auto-show floating preview to default")}
            onClick={() =>
              updateSettings({
                browserAutoShowFloatingPreview: DEFAULT_BROWSER_AUTO_SHOW_FLOATING_PREVIEW,
              })
            }
          />
        ) : null
      }
      control={
        <Switch
          disabled={disabled}
          checked={autoShow}
          onCheckedChange={(checked) =>
            updateSettings({ browserAutoShowFloatingPreview: Boolean(checked) })
          }
          aria-label={gt("Auto-show floating preview")}
        />
      }
    />
  );
}
function BrowserProfilesSetting({ disabled }: { readonly disabled: boolean }) {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const userProfiles = useClientSettings((settings) => settings.browserProfiles);
  const defaultProfileId = useClientSettings((settings) => settings.browserDefaultProfileId);
  const settingsHydrated = useClientSettingsHydrated();
  // Profile edits pair with profile data on disk, so they save for this device in every scope.
  const updateSettings = useUpdatePrimarySettings();
  const updateDefaultProfile = useUpdateScopedSettings();
  const { scope } = useSettingsScope();
  // The default profile is a device preference, which a project cannot override.
  const defaultProfileReadOnly = scope.kind === "project";
  const primaryEnvironment = useServer();
  const environmentsReady = primaryEnvironment.connection.phase === "connected";
  const [profilePendingRemoval, setProfilePendingRemoval] = useState<BrowserProfile | null>(null);
  const [profilePendingClear, setProfilePendingClear] = useState<BrowserProfile | null>(null);
  const [profileRemovalError, setProfileRemovalError] = useState<string | null>(null);
  const [profileRemovalInFlight, setProfileRemovalInFlight] = useState(false);

  const runClearServerProfile = useAtomCommand(preview.clearProfile, {
    reportFailure: false,
  });
  const serverProfileData: ServerProfileData = {
    available: primaryEnvironment.serverConfig?.environment.capabilities.serverBrowser === true,
    clear: async (profileId) => {
      const result = await runClearServerProfile({ profileId });
      if (result._tag === "Failure") throw squashAtomCommandFailure(result);
    },
  };
  const removalAvailable = environmentsReady && serverProfileData.available;
  const profileWritesDisabled = disabled || !settingsHydrated;
  const profiles = resolveBrowserProfiles(userProfiles);
  const listedProfiles = profiles.filter((profile) => profile.kind !== "incognito");
  const resolvedDefaultId =
    findBrowserProfile(listedProfiles, defaultProfileId)?.id ?? DEFAULT_BROWSER_PROFILE_ID;
  const createProfile = (baseName: string) => {
    if (!settingsHydrated) return undefined;
    const currentProfiles = getClientSettings().browserProfiles;
    // Check live settings; repeated clicks before render can bypass the disabled control.
    if (currentProfiles.length >= BROWSER_PROFILE_MAX_COUNT) return undefined;
    const resolvedProfiles = resolveBrowserProfiles(currentProfiles);
    const taken = new Set(resolvedProfiles.map((profile) => profile.name));
    let name = baseName;
    for (let index = 2; taken.has(name); index += 1) name = `${baseName} ${index}`;
    const profile = { id: `profile-${randomUUID()}`, name, kind: "persistent" as const };
    updateSettings({ browserProfiles: [...currentProfiles, profile] });
    return profile;
  };
  const renameProfile = (id: string, next: string) => {
    if (!settingsHydrated) return;
    const name = next.trim().slice(0, BROWSER_PROFILE_NAME_MAX_LENGTH);
    if (name === "") return;
    const currentProfiles = getClientSettings().browserProfiles;
    updateSettings({
      browserProfiles: currentProfiles.map((profile) =>
        profile.id === id ? { ...profile, name } : profile,
      ),
    });
  };
  const clearProfileData = (id: string, name: string) => {
    if (!settingsHydrated) return;
    if (!removalAvailable) {
      toastManager.add({
        type: "error",
        title: gt("Could not clear {name}''s data", { name }),
        description: gt("You're not connected to a server yet."),
      });
      return;
    }
    void clearBrowserProfileData(id, serverProfileData)
      .then(() => {
        toastManager.add({
          type: "success",
          title: gt("Cleared {name}''s cookies and cache", { name }),
        });
      })
      .catch(() => {
        toastManager.add({
          type: "error",
          title: gt("Could not clear {name}''s data", { name }),
        });
      });
  };
  const removeProfile = async (id: string) => {
    if (!settingsHydrated) return;
    if (!removalAvailable) {
      setProfileRemovalError(gt("Connect to the server before removing this profile."));
      return;
    }
    setProfileRemovalError(null);
    setProfileRemovalInFlight(true);
    try {
      await clearBrowserProfileData(id, serverProfileData);
    } catch {
      setProfileRemovalError(gt("Profile data could not be deleted. Try again."));
      setProfileRemovalInFlight(false);
      return;
    }
    const currentSettings = getClientSettings();
    updateSettings({
      browserProfiles: currentSettings.browserProfiles.filter((profile) => profile.id !== id),
      ...(currentSettings.browserDefaultProfileId === id
        ? { browserDefaultProfileId: DEFAULT_BROWSER_PROFILE_ID }
        : {}),
    });
    setProfileRemovalInFlight(false);
    setProfilePendingRemoval(null);
  };
  const atProfileLimit = userProfiles.length >= BROWSER_PROFILE_MAX_COUNT;
  return (
    <SettingsRow
      {...searchableSetting("browser-profiles")}
      description={gt(
        "Profiles separate cookies and logins. Incognito data is cleared when the app closes.",
      )}
      control={
        <Menu>
          <MenuTrigger
            render={<Button size="sm" variant="outline" disabled={profileWritesDisabled} />}
          >
            <PlusIcon />
            <T>Add profile</T>
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem
              disabled={!settingsHydrated || atProfileLimit}
              onClick={() => createProfile(gt("New profile"))}
            >
              <T>Blank profile</T>
            </MenuItem>
            {atProfileLimit ? (
              <MenuItem disabled>
                <T>You&rsquo;ve reached the profile limit</T>
              </MenuItem>
            ) : null}
          </MenuPopup>
        </Menu>
      }
    >
      <div className="mt-2 mb-2 overflow-hidden rounded-lg border border-border/60">
        {listedProfiles.map((profile, index) => {
          const builtIn = isBuiltInBrowserProfileId(profile.id);
          const isDefault = profile.id === resolvedDefaultId;
          return (
            <div
              key={profile.id}
              className={cn(
                "flex items-center gap-3 px-3 py-2",
                index > 0 && "border-t border-border/60",
              )}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2">
                {builtIn ? (
                  <span
                    className={cn(
                      "truncate text-sm text-foreground",
                      profileWritesDisabled && "opacity-64",
                    )}
                  >
                    {profile.name}
                  </span>
                ) : (
                  <DraftInput
                    nativeInput
                    size="sm"
                    className="w-full max-w-56"
                    aria-label={gt("Rename {name}", { name: profile.name })}
                    disabled={profileWritesDisabled}
                    maxLength={BROWSER_PROFILE_NAME_MAX_LENGTH}
                    value={profile.name}
                    onCommit={(next) => renameProfile(profile.id, next)}
                  />
                )}
                {isDefault ? (
                  <span className={cn("flex", profileWritesDisabled && "opacity-64")}>
                    <Badge>{gt("Default", { $context: "default browser profile badge" })}</Badge>
                  </span>
                ) : null}
              </span>
              <Menu>
                <MenuTrigger
                  render={
                    <Button
                      size="icon-xs"
                      variant="ghost-muted"
                      disabled={profileWritesDisabled}
                      aria-label={gt("{name} options", { name: profile.name })}
                    />
                  }
                >
                  <MoreVertical />
                </MenuTrigger>
                <MenuPopup align="end">
                  <MenuItem
                    disabled={!settingsHydrated || isDefault || defaultProfileReadOnly}
                    onClick={() => {
                      if (settingsHydrated) {
                        updateDefaultProfile({ browserDefaultProfileId: profile.id });
                      }
                    }}
                  >
                    <T>Set as default</T>
                  </MenuItem>
                  <MenuItem
                    disabled={!settingsHydrated || !removalAvailable}
                    onClick={() => {
                      if (serverProfileData.available) {
                        setProfilePendingClear(profile);
                      } else clearProfileData(profile.id, profile.name);
                    }}
                  >
                    <T>Clear cookies and cache</T>
                  </MenuItem>
                  {builtIn ? null : (
                    <MenuItem
                      variant="destructive"
                      disabled={!settingsHydrated || !removalAvailable}
                      onClick={() => {
                        if (settingsHydrated) setProfilePendingRemoval(profile);
                      }}
                    >
                      <T>Remove profile and data</T>
                    </MenuItem>
                  )}
                  {!removalAvailable ? (
                    <>
                      <MenuSeparator />
                      <MenuItem disabled>
                        {environmentsReady
                          ? gt("Connect to the server to clear profile data")
                          : gt("Checking the server…")}
                      </MenuItem>
                    </>
                  ) : null}
                </MenuPopup>
              </Menu>
            </div>
          );
        })}
      </div>
      <AlertDialog
        open={profilePendingRemoval !== null}
        onOpenChange={(open) => {
          if (!open && !profileRemovalInFlight) {
            setProfilePendingRemoval(null);
            setProfileRemovalError(null);
          }
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>
                Remove “<Var>{profilePendingRemoval?.name}</Var>”?
              </T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>
                Its cookies and logins are deleted. Desktop tabs already open in this profile stay
                open until you close them; server browser tabs close now.
              </T>
            </AlertDialogDescription>
            {profileRemovalError ? (
              <p aria-live="polite" className="text-sm text-destructive">
                {profileRemovalError}
              </p>
            ) : null}
            {!removalAvailable ? (
              <p className="text-sm text-muted-foreground">
                <T>Connect to the server to remove this profile and its data.</T>
              </p>
            ) : null}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose
              disabled={profileRemovalInFlight}
              render={<Button variant="outline" disabled={profileRemovalInFlight} />}
            >
              <T>Cancel</T>
            </AlertDialogClose>
            <Button
              variant="destructive"
              disabled={profileRemovalInFlight || !settingsHydrated || !removalAvailable}
              onClick={() => {
                if (profilePendingRemoval && settingsHydrated && removalAvailable) {
                  void removeProfile(profilePendingRemoval.id);
                }
              }}
            >
              {profileRemovalInFlight ? gt("Removing…") : gt("Remove profile")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
      <AlertDialog
        open={profilePendingClear !== null}
        onOpenChange={(open) => {
          if (!open) setProfilePendingClear(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>
                Clear “<Var>{profilePendingClear?.name}</Var>”’s cookies and cache?
              </T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>
                You are signed out of its sites. Server browser tabs open in this profile close now.
              </T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button
              variant="destructive"
              onClick={() => {
                if (profilePendingClear)
                  clearProfileData(profilePendingClear.id, profilePendingClear.name);
                setProfilePendingClear(null);
              }}
            >
              <T>Clear data</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </SettingsRow>
  );
}
export function BrowserSettingsPanel() {
  const searchableSetting = useSearchableSetting();
  const gt = useGT();
  const desktopOnly = !isElectron;
  const desktopOnlyMessage = desktopOnly ? gt("Only available in the desktop app.") : undefined;
  return (
    <SettingsPageContainer>
      <SettingsSection id="browser-agent-access" title={gt("Agent access")}>
        <AgentBrowserAccessSetting />
      </SettingsSection>
      <SettingsSection id="browser" title={gt("Browsing")}>
        <SettingsUnavailableGroup message={desktopOnlyMessage}>
          <BrowserProfilesSetting disabled={desktopOnly} />
          <BrowserLinkTargetSetting disabled={desktopOnly} />
          <BrowserAutoShowFloatingPreviewSetting disabled={desktopOnly} />
        </SettingsUnavailableGroup>
        {/* Not desktop-only: web clients search from server-run browser tabs too. */}
        <BrowserSearchEngineSetting />
        <AdvancedSettings
          targetIds={[
            searchableSetting("browser-default-viewport").id,
            searchableSetting("browser-default-zoom").id,
            searchableSetting("browser-default-appearance").id,
          ]}
        >
          <SettingsUnavailableGroup message={desktopOnlyMessage}>
            <BrowserViewportSetting disabled={desktopOnly} />
            <BrowserZoomSetting disabled={desktopOnly} />
            <BrowserAppearanceSetting disabled={desktopOnly} />
          </SettingsUnavailableGroup>
        </AdvancedSettings>
      </SettingsSection>
      <SettingsSection id="browser-recordings" title={gt("Recordings")}>
        <SettingsUnavailableGroup message={desktopOnlyMessage}>
          <BrowserRecordingFrameRateSetting disabled={desktopOnly} />
          <BrowserRecordingInputSettings disabled={desktopOnly} />
        </SettingsUnavailableGroup>
      </SettingsSection>
    </SettingsPageContainer>
  );
}
export function DevicesSettingsPanel() {
  return (
    <SettingsPageContainer>
      <DeviceIntegrationSettings />
    </SettingsPageContainer>
  );
}
