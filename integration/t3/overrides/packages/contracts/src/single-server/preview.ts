import * as Native from "../previewAutomation.ts";
import * as Struct from "effect/Struct";
import { strictStruct } from "./strictStruct.ts";
import { Schema } from "effect";

export * from "../preview.ts";
export {
  PREVIEW_AUTOMATION_V1_OPERATIONS,
  PREVIEW_AUTOMATION_SERVER_OPERATIONS,
  PreviewAutomationOperation,
  PreviewAutomationTabTargetInput,
  PreviewAutomationTabOwner,
  PreviewAutomationProfile,
  PreviewAutomationLoadError,
  PreviewAutomationStatus,
  PreviewAutomationDialogInput,
  PreviewAutomationOpenInput,
  BrowserNavigationTarget,
  PreviewAutomationNavigateInput,
  PreviewAutomationResizeInput,
  PreviewAutomationResizeResult,
  PreviewAutomationColorScheme,
  PreviewAutomationSetColorSchemeInput,
  PreviewAutomationSetColorSchemeResult,
  PreviewAutomationClickInput,
  PreviewAutomationHoverInput,
  PreviewAutomationSelectInput,
  PreviewAutomationSelectResult,
  PreviewAutomationDragInput,
  PreviewAutomationUploadInput,
  PreviewAutomationTypeInput,
  PreviewAutomationPressInput,
  PreviewAutomationScrollInput,
  PreviewAutomationActInputs,
  PreviewAutomationActInput,
  PreviewAutomationEvaluateInput,
  PreviewAutomationWaitForInput,
  PreviewAutomationConsoleEntry,
  PreviewAutomationNetworkEntry,
  PreviewAutomationActionEvent,
  PreviewAutomationSnapshot,
  PreviewAutomationSnapshotInput,
  PreviewAutomationSnapshotMetadata,
  PreviewAutomationRecordingStatus,
  PREVIEW_RECORDING_STOP_TIMEOUT_MS,
  PreviewAutomationRecordingArtifact,
  PreviewAutomationClientId,
  PreviewAutomationConnectionId,
  PreviewAutomationRequest,
  PreviewAutomationStreamEvent,
  PreviewAutomationResponse,
  SERVER_BROWSER_AUTOMATION_CLIENT_ID,
  PreviewAutomationSnapshotStage,
  PreviewAutomationTimeoutDetail,
  PreviewAutomationControlReason,
  PreviewAutomationRecordingTransferError,
  PreviewAutomationRecordingDesktopUpdateRequiredError,
  PreviewAutomationRecordingTooLargeError,
  PreviewAutomationRecordingDeadlineExpiredError,
} from "../previewAutomation.ts";
export type { PreviewAutomationAction } from "../previewAutomation.ts";

export const PreviewAutomationHostIdentity = Native.PreviewAutomationHostIdentity.mapFields(
  (fields) => ({
    ...Struct.omit(fields, ["environmentId"]),
  }),
).pipe(strictStruct);
export type PreviewAutomationHostIdentity = typeof PreviewAutomationHostIdentity.Type;

export const PreviewAutomationHost = Native.PreviewAutomationHost.mapFields((fields) => ({
  ...Struct.omit(fields, ["environmentId"]),
})).pipe(strictStruct);
export type PreviewAutomationHost = typeof PreviewAutomationHost.Type;

export const PreviewAutomationHostFocus = Native.PreviewAutomationHostFocus.mapFields((fields) => ({
  ...Struct.omit(fields, ["environmentId"]),
})).pipe(strictStruct);
export type PreviewAutomationHostFocus = typeof PreviewAutomationHostFocus.Type;

export class PreviewAutomationUnavailableError extends Schema.TaggedError<PreviewAutomationUnavailableError>()(
  "PreviewAutomationUnavailableError",
  Struct.omit(Native.PreviewAutomationUnavailableError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    return `MCP credential does not grant the ${this.capability} capability: browser preview tools are off for this thread. Do not retry them. To check a page, use a headless browser from the shell, such as Playwright, or curl. The user can turn on "Agent browser access" in Settings; it applies when the agent session next starts.`;
  }
}

export class McpCapabilityUnavailableError extends Schema.TaggedError<McpCapabilityUnavailableError>()(
  "McpCapabilityUnavailableError",
  Struct.omit(Native.McpCapabilityUnavailableError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    return `MCP credential does not grant the ${this.capability} capability.`;
  }
}

export class PreviewAutomationNoAvailableHostError extends Schema.TaggedError<PreviewAutomationNoAvailableHostError>()(
  "PreviewAutomationNoAvailableHostError",
  Struct.omit(Native.PreviewAutomationNoAvailableHostError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    return `No preview automation host is available for ${this.operation} on this server. The server-owned browser may be starting or reconnecting. Retry preview_status, then call preview_open if no tab is available. If it remains unavailable, report the browser connection failure.`;
  }
}

export class PreviewAutomationUnsupportedClientError extends Schema.TaggedError<PreviewAutomationUnsupportedClientError>()(
  "PreviewAutomationUnsupportedClientError",
  Struct.omit(Native.PreviewAutomationUnsupportedClientError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    return `Preview automation client ${this.clientId} does not support ${this.operation}.`;
  }
}

export class PreviewAutomationTabNotFoundError extends Schema.TaggedError<PreviewAutomationTabNotFoundError>()(
  "PreviewAutomationTabNotFoundError",
  Struct.omit(Native.PreviewAutomationTabNotFoundError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    return this.tabId
      ? `Preview tab ${this.tabId} was not found for ${this.operation}. Omit tabId to use the current tab, or call preview_open.`
      : `No active preview tab was found for ${this.operation}. Call preview_open first.`;
  }
}

export class PreviewAutomationTimeoutError extends Schema.TaggedError<PreviewAutomationTimeoutError>()(
  "PreviewAutomationTimeoutError",
  Struct.omit(Native.PreviewAutomationTimeoutError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    const summary = `Preview automation ${this.operation} timed out after ${this.timeoutMs}ms.`;
    const stages = this.pendingStages?.length
      ? ` Waiting for: ${this.pendingStages.join(", ")}.`
      : "";
    const reason = this.reason === undefined ? "" : ` ${this.reason}`;
    return `${summary}${stages}${reason}`;
  }
}

export class PreviewAutomationControlInterruptedError extends Schema.TaggedError<PreviewAutomationControlInterruptedError>()(
  "PreviewAutomationControlInterruptedError",
  Struct.omit(Native.PreviewAutomationControlInterruptedError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    if (this.reason === "agentMismatch")
      return "This browser tab belongs to another agent session or a human. Open your own tab.";
    if (this.reason === "unclaimedTab")
      return "This tab has no agent owner. Ask the user to close it in the browser panel.";
    if (this.reason === "humanControl")
      return "A human controls this browser tab. Wait until they release control.";
    if (this.reason === "tabRequired")
      return "Multiple browser tabs belong to this session. Pass a tabId from preview_open or from the tabs listed by preview_status.";
    if (this.reason === "dialogPending")
      return "A browser dialog is pending. Read preview_status and resolve it with preview_dialog.";
    if (this.reason === "tabLimit")
      return "Too many server browser tabs are open. Close one with t3_preview_close, or reuse a tabId from preview_status tabs.";
    if (this.reason === "closed") return "This browser tab is closed. Call preview_open.";
    if (this.reason === "interrupted")
      return "Browser control changed. Take a fresh snapshot before trying again.";
    return `Preview automation ${this.operation} was interrupted on client ${this.clientId}.`;
  }
}

export class PreviewAutomationExecutionError extends Schema.TaggedError<PreviewAutomationExecutionError>()(
  "PreviewAutomationExecutionError",
  Struct.omit(Native.PreviewAutomationExecutionError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    return this.reason === undefined
      ? `Preview automation ${this.operation} failed on client ${this.clientId}.`
      : `Preview automation ${this.operation} failed: ${this.reason}`;
  }
}

export class PreviewAutomationInvalidSelectorError extends Schema.TaggedError<PreviewAutomationInvalidSelectorError>()(
  "PreviewAutomationInvalidSelectorError",
  Struct.omit(Native.PreviewAutomationInvalidSelectorError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    if (this.staleRef)
      return "This element ref is stale. Navigation, dialogs, and new snapshots replace refs; take a fresh snapshot and use its refs.";
    if (this.selectorKind !== undefined && this.selectorLength !== undefined) {
      const guidance =
        this.selectorKind === "locator"
          ? "Use aria-ref=<ref> from the latest snapshot or a Playwright role/text selector; put CSS in selector."
          : "selector takes CSS; use locator for aria-ref=<ref>, role, or text targets.";
      return `Preview automation ${this.operation} received an invalid ${this.selectorKind} (${this.selectorLength} characters). ${guidance}`;
    }
    return `Preview automation ${this.operation} received an invalid selector.`;
  }
}

export class PreviewAutomationTargetNotEditableError extends Schema.TaggedError<PreviewAutomationTargetNotEditableError>()(
  "PreviewAutomationTargetNotEditableError",
  Struct.omit(Native.PreviewAutomationTargetNotEditableError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    if (this.selectorKind === "focused-element") {
      return `Preview automation ${this.operation} requires an editable focused element.`;
    }
    if (this.selectorKind !== undefined && this.selectorLength !== undefined) {
      return `Preview automation ${this.operation} requires an editable ${this.selectorKind} (${this.selectorLength} characters).`;
    }
    return `Preview automation ${this.operation} requires an editable target.`;
  }
}

export class PreviewAutomationResultTooLargeError extends Schema.TaggedError<PreviewAutomationResultTooLargeError>()(
  "PreviewAutomationResultTooLargeError",
  Struct.omit(Native.PreviewAutomationResultTooLargeError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    const summary =
      this.maximumBytes === undefined
        ? `Preview automation ${this.operation} produced a result that is too large.`
        : `Preview automation ${this.operation} produced a result larger than ${this.maximumBytes} bytes.`;
    return summary;
  }
}

export class PreviewAutomationClientDisconnectedError extends Schema.TaggedError<PreviewAutomationClientDisconnectedError>()(
  "PreviewAutomationClientDisconnectedError",
  Struct.omit(Native.PreviewAutomationClientDisconnectedError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    return `Preview automation client ${this.clientId} disconnected during ${this.operation}.`;
  }
}

export class PreviewAutomationRequestQueueClosedError extends Schema.TaggedError<PreviewAutomationRequestQueueClosedError>()(
  "PreviewAutomationRequestQueueClosedError",
  Struct.omit(Native.PreviewAutomationRequestQueueClosedError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    return `Preview automation client ${this.clientId} stopped accepting ${this.operation} requests.`;
  }
}

export class PreviewAutomationRemoteUnavailableError extends Schema.TaggedError<PreviewAutomationRemoteUnavailableError>()(
  "PreviewAutomationRemoteUnavailableError",
  Struct.omit(Native.PreviewAutomationRemoteUnavailableError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    return `Preview automation ${this.operation} is unavailable on client ${this.clientId}.`;
  }
}

export class PreviewAutomationMalformedResponseError extends Schema.TaggedError<PreviewAutomationMalformedResponseError>()(
  "PreviewAutomationMalformedResponseError",
  Struct.omit(Native.PreviewAutomationMalformedResponseError.fields, ["_tag", "environmentId"]),
) {
  override get message(): string {
    return `Preview automation client ${this.clientId} returned a malformed response for ${this.operation}.`;
  }
}

export const PreviewAutomationError = Schema.Union([
  Native.PreviewAutomationRecordingTransferError,
  Native.PreviewAutomationRecordingDesktopUpdateRequiredError,
  Native.PreviewAutomationRecordingTooLargeError,
  Native.PreviewAutomationRecordingDeadlineExpiredError,
  PreviewAutomationUnavailableError,
  PreviewAutomationNoAvailableHostError,
  PreviewAutomationUnsupportedClientError,
  PreviewAutomationTabNotFoundError,
  PreviewAutomationTimeoutError,
  PreviewAutomationControlInterruptedError,
  PreviewAutomationExecutionError,
  PreviewAutomationInvalidSelectorError,
  PreviewAutomationTargetNotEditableError,
  PreviewAutomationResultTooLargeError,
  PreviewAutomationClientDisconnectedError,
  PreviewAutomationRequestQueueClosedError,
  PreviewAutomationRemoteUnavailableError,
  PreviewAutomationMalformedResponseError,
]);
export type PreviewAutomationError = typeof PreviewAutomationError.Type;

export const PreviewUrlResolution = Native.PreviewUrlResolution.mapFields((fields) => ({
  ...Struct.omit(fields, ["environmentId"]),
})).pipe(strictStruct);
export type PreviewUrlResolution = typeof PreviewUrlResolution.Type;
