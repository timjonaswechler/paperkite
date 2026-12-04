import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/single-server/state/runtime";
import type {
  StorageCleanupReport,
  StorageCleanupSettings,
} from "@t3tools/contracts/single-server";
import { useRef, useState } from "react";
import { formatBytes } from "../../lib/formatBytes";

import { T, useGT, Var } from "gt-react";
import { server } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

import { AnimatedHeight } from "../AnimatedHeight";
import { Button } from "../ui/button";

import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "../ui/number-field";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { DatabaseStorageNotice } from "./DatabaseStorageNotice";
import { FoldedSettingsSection } from "./FoldedSettingsSection";
import { SettingsGroup } from "./SettingsGroup";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsScopeNotice } from "./SettingsScopeNotice";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

type SaveOptions = Parameters<ReturnType<typeof useUpdateScopedSettings>>[1];
function RetentionControl({
  label,
  value,
  onChange,
  minimum = 1,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null, onFailed: () => void) => void;
  minimum?: number;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState(value);
  const [savedValue, setSavedValue] = useState(value);
  // Saving an age can start a cleanup sweep, so turning a rule on only opens a draft.
  // While its first save is in flight this holds that submission.
  const [enabling, setEnabling] = useState<
    | "draft"
    | "edited"
    | {
        days: number;
      }
    | null
  >(null);
  // Holds an age until Enter or focus leaves the row: one edited before focus moved to the
  // switch, so switching off never saves it first, or one stepped toward a rule's first age,
  // so raising it from 8 never saves a shorter age on the way.
  const [held, setHeld] = useState(false);
  // Hides a saved rule's age once it is switched off, so no blur can save it after null.
  const [switchedOff, setSwitchedOff] = useState(false);
  if (savedValue !== value) {
    setSavedValue(value);
    setDraft(value);
    setEnabling(null);
    setHeld(false);
    setSwitchedOff(false);
  }
  const pending = typeof enabling === "object" ? enabling : null;
  const on = (value !== null && !switchedOff) || enabling !== null;
  const row = useRef<HTMLDivElement>(null);
  const commit = (next: number) => {
    const days = Math.min(3650, Math.max(minimum, Math.round(next)));
    setDraft(days);
    setHeld(false);
    if (days === pending?.days) return;
    if (value !== null) {
      onChange(days, () => {});
      return;
    }
    const submission = { days };
    setEnabling(submission);
    onChange(days, () => setEnabling((current) => (current === submission ? null : current)));
  };
  const switchOff = () => {
    setDraft(value);
    setHeld(false);
    setEnabling(null);
    if (value === null && pending === null) return;
    setSwitchedOff(true);
    onChange(null, () => setSwitchedOff(false));
  };
  return (
    <div
      ref={row}
      className="flex items-center gap-3"
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        if (held && draft !== null) commit(draft);
        else setEnabling((current) => (typeof current === "string" ? null : current));
      }}
    >
      {on ? (
        <NumberField
          value={draft}
          min={minimum}
          max={3650}
          step={1}
          size="sm"
          className="w-auto"
          onValueChange={(next) => {
            setDraft(next);
            setEnabling((current) => (current === "draft" ? "edited" : current));
          }}
          onValueCommitted={(next, { reason, event }) => {
            if (next === null) setDraft(value);
            else if (
              reason === "input-blur"
                ? event instanceof FocusEvent &&
                  event.relatedTarget instanceof Node &&
                  row.current?.contains(event.relatedTarget)
                : value === null
            ) {
              setDraft(next);
              setHeld(true);
            } else commit(next);
          }}
        >
          <NumberFieldGroup>
            <NumberFieldDecrement aria-label={gt("Decrease {label}", { label })} />
            <NumberFieldInput
              aria-label={gt("{label} in days", { label })}
              autoFocus={value === null}
              size={5}
              className="w-auto grow-0 text-right"
              // Any typed or pasted edit replaces a held age: NumberField commits it on blur itself,
              // and text it cannot parse yet must not leave the held age to be saved.
              onChange={() => setHeld(false)}
              onPaste={() => setHeld(false)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                if (event.key === "Enter") {
                  // Blurring lets NumberField parse the visible text and commit it once. It
                  // skips an unedited value, so an untouched draft is committed here.
                  const input = event.currentTarget;
                  const shown =
                    draft !== null && input.value === new Intl.NumberFormat().format(draft);
                  if (enabling === "draft" && shown) commit(draft);
                  input.blur();
                } else if (event.key === "Escape" && (held || typeof enabling === "string")) {
                  // An unhandled Escape closes the settings page.
                  event.preventDefault();
                  event.stopPropagation();
                  setDraft(pending?.days ?? value);
                  setHeld(false);
                  setEnabling((current) => (typeof current === "string" ? null : current));
                }
              }}
            />
            <span aria-hidden="true" className="self-center pr-2 text-xs">
              days
            </span>
            <NumberFieldIncrement aria-label={gt("Increase {label}", { label })} />
          </NumberFieldGroup>
        </NumberField>
      ) : (
        <span className="text-xs text-muted-foreground">
          <T>Off</T>
        </span>
      )}
      <Switch
        aria-label={label}
        checked={on}
        // Keeps focus in the age field, so switching off never commits an edited age first.
        onMouseDown={(event) => event.preventDefault()}
        onCheckedChange={(enabled) => {
          if (enabled) {
            setDraft(8);
            setEnabling("draft");
          } else switchOff();
        }}
      />
    </div>
  );
}
function CleanupResults({
  report,
  environmentLabel,
}: {
  report: StorageCleanupReport;
  environmentLabel: string;
}) {
  const gt = useGT();
  return (
    <>
      {report.entries
        .filter((entry) => entry.kind !== "worktree")
        .map((entry, index) => {
          const name =
            entry.kind === "worktree"
              ? ((entry.threadId === null
                  ? entry.path
                  : entry.path?.split(/[\\/]/).findLast(Boolean)) ?? gt("Worktrees"))
              : entry.kind === "logs"
                ? gt("Rotated logs")
                : gt("Browser artifacts");
          return (
            <SettingsRow
              key={`${entry.path ?? entry.kind}:${entry.threadId ?? index}`}
              title={<span className="wrap-anywhere select-text">{name}</span>}
              description={
                <span className="block space-y-2 wrap-anywhere select-text">
                  <span className={`block ${entry.outcome === "failed" ? "text-destructive" : ""}`}>
                    {entry.reason}
                  </span>
                  <span className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border-l border-border/60 pl-3">
                    <span>
                      <T>Machine</T>
                    </span>
                    <span className="text-foreground/80">{environmentLabel}</span>
                    {entry.projectPath && (
                      <>
                        <span>
                          <T>Project</T>
                        </span>
                        <code className="text-foreground/80">{entry.projectPath}</code>
                      </>
                    )}
                    {entry.path && (
                      <>
                        <span>
                          <T>Folder</T>
                        </span>
                        <code className="text-foreground/80">{entry.path}</code>
                      </>
                    )}
                    {entry.threadTitle && (
                      <>
                        <span>
                          <T>Thread</T>
                        </span>
                        <span>{entry.threadTitle}</span>
                      </>
                    )}
                  </span>
                </span>
              }
              control={
                (entry.outcome === "removed" ||
                  (entry.outcome === "kept" && entry.bytes !== null)) && (
                  <span className="text-xs text-muted-foreground">
                    {[
                      entry.kind !== "worktree" && entry.files !== null
                        ? gt("{count, plural, one {{formatted} file} other {{formatted} files}}", {
                            count: entry.files,
                            formatted: entry.files.toLocaleString(),
                          })
                        : null,
                      entry.bytes !== null ? formatBytes(entry.bytes) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )
              }
            />
          );
        })}
      {report.omittedCount > 0 && (
        <p className="px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
          {gt(
            "{omitted, plural, one {{environment}: {count} more results.} other {{environment}: {count} more results.}}",
            {
              omitted: report.omittedCount,
              environment: environmentLabel,
              count: report.omittedCount.toLocaleString(),
            },
          )}
        </p>
      )}
      {report.entries.length === 0 && report.omittedCount === 0 && (
        <p className="px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
          <T>
            <Var>{environmentLabel}</Var>: Nothing needed cleanup.
          </T>
        </p>
      )}
    </>
  );
}

function CleanupSection() {
  const gt = useGT();
  const { server: currentServer } = useSettingsScope();
  const [pending, setPending] = useState(false);
  const run = useAtomCommand(server.runStorageCleanup);
  const query = useAtomValue(server.storageCleanupReport({}));
  const allowed = useAtomValue(server.runStorageCleanup.permissionAtom());
  const report = query._tag === "Success" ? query.value : null;
  const settings = currentServer.serverConfig?.settings.storageCleanup;
  const supported = currentServer.serverConfig?.environment.capabilities.storageCleanupRun === true;
  const hasRules =
    settings && (settings.browserArtifactsAfterDays !== null || settings.logsAfterDays !== null);
  const deleteNow = async () => {
    if (pending || !allowed) return;
    setPending(true);
    const result = await run({});
    setPending(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result))
      toastManager.add({
        type: "error",
        title: gt("Could not run cleanup"),
        description: String(squashAtomCommandFailure(result)),
      });
    if (result._tag === "Success" && result.value.counts.failed > 0)
      toastManager.add({
        type: "error",
        title: gt("Cleanup failed"),
        description: result.value.entries.find((entry) => entry.outcome === "failed")?.reason,
      });
  };
  if (!supported) return null;
  return (
    <SettingsSection id="storage-cleanup" title={gt("Cleanup")} variant="plain">
      <SettingsGroup>
        <SettingsRow
          title={gt("Delete now")}
          description={
            !hasRules
              ? gt("Turn on a cleanup rule to use this.")
              : query._tag === "Failure"
                ? gt("Could not load the last run.")
                : report
                  ? gt("{removed} removed, {kept} kept, {failed} failed", report.counts)
                  : gt("Cleanup hasn't run yet.")
          }
          control={
            <Button
              variant="outline"
              size="sm"
              disabled={pending || !hasRules || !allowed}
              onClick={() => void deleteNow()}
            >
              {pending ? gt("Deleting…") : gt("Delete now")}
            </Button>
          }
        />
      </SettingsGroup>
      {report ? (
        <FoldedSettingsSection
          id="storage-cleanup-last-run"
          title={gt("Last run")}
          headerPlacement="inside"
        >
          <CleanupResults report={report} environmentLabel={currentServer.label} />
        </FoldedSettingsSection>
      ) : null}
    </SettingsSection>
  );
}

function StorageCleanupScopeNotice() {
  const gt = useGT();
  return (
    <SettingsScopeNotice inline target="environment">
      {gt("Update the server to use storage cleanup.")}
    </SettingsScopeNotice>
  );
}
/** Retention for logs and captures, and the manual cleanup run. */
export function StorageCleanupSections() {
  const gt = useGT();
  const { scope, server: currentServer } = useSettingsScope();
  const scopedSettings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const settings = scopedSettings.storageCleanup;
  const artifactsStatus = undefined;
  const logsStatus = undefined;
  if (scope.kind === "project")
    return (
      <SettingsScopeNotice target="environment">
        {gt("Storage cleanup is a server-wide setting. Select Defaults to change it.")}
      </SettingsScopeNotice>
    );
  const update = (patch: Partial<StorageCleanupSettings>, options: SaveOptions) =>
    updateSettings({ storageCleanup: patch }, options);
  const databaseStorageNotice =
    currentServer.serverConfig?.environment.capabilities.databaseStorage === true ? (
      <DatabaseStorageNotice />
    ) : null;
  if (currentServer.serverConfig?.environment.capabilities.storageCleanup !== true) {
    return (
      <>
        {databaseStorageNotice}
        <SettingsSection id="storage-artifacts" title={gt("Artifacts and logs")} variant="plain">
          <StorageCleanupScopeNotice />
        </SettingsSection>
      </>
    );
  }
  return (
    <>
      {databaseStorageNotice}
      <SettingsSection id="storage-artifacts" title={gt("Artifacts and logs")}>
        <AnimatedHeight>
          <SettingsRow
            title={gt("Delete old browser artifacts")}
            status={artifactsStatus}
            managedPaths={["storageCleanup.browserArtifactsAfterDays"]}
            description={gt(
              "Delete saved browser captures after this many days. Older capture links will no longer open.",
            )}
            serverScoped
            control={
              <RetentionControl
                label={gt("Delete old browser artifacts")}
                value={settings.browserArtifactsAfterDays}
                onChange={(browserArtifactsAfterDays, onFailed) =>
                  update({ browserArtifactsAfterDays }, { onFailed })
                }
              />
            }
          />
        </AnimatedHeight>
        <AnimatedHeight>
          <SettingsRow
            title={gt("Delete old rotated logs")}
            status={logsStatus}
            managedPaths={["storageCleanup.logsAfterDays"]}
            description={gt(
              "Delete inactive rotated log files after this many days. Current logs are kept.",
            )}
            serverScoped
            control={
              <RetentionControl
                label={gt("Delete old rotated logs")}
                value={settings.logsAfterDays}
                onChange={(logsAfterDays, onFailed) => update({ logsAfterDays }, { onFailed })}
              />
            }
          />
        </AnimatedHeight>
      </SettingsSection>
      <CleanupSection />
    </>
  );
}
