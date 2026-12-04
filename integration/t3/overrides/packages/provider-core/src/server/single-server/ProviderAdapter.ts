import * as Context from "effect/Context";
import {
  OrchestrationV2AppThread,
  OrchestrationV2Subagent,
  OrchestrationV2ConversationMessage,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/single-server";
import * as Native from "../ProviderAdapter.ts";

export {
  ProviderAdapterV2RuntimeWorkspace,
  ProviderAdapterV2RuntimePolicy,
  ProviderAdapterV2TurnMessage,
  ProviderAdapterV2SessionStatus,
  ProviderAdapterCapabilitiesError,
  ProviderAdapterOpenSessionError,
  ProviderAdapterCloseSessionError,
  ProviderAdapterResumeThreadError,
  ProviderAdapterThreadInUseError,
  ProviderResumeUnsupportedError,
  ProviderCompactionUnsupportedError,
  ProviderAdapterEnsureThreadError,
  ProviderAdapterReadThreadSnapshotError,
  ProviderAdapterRollbackThreadError,
  ProviderAdapterForkThreadError,
  ProviderAdapterTurnStartError,
  ProviderAdapterSteerRunUnsupportedError,
  ProviderAdapterSteerDeclinedError,
  ProviderAdapterSteerRunError,
  ProviderAdapterInterruptError,
  ProviderAdapterInterruptTimeoutError,
  ProviderAdapterRuntimeRequestResponseError,
  ProviderAdapterEventStreamError,
  ProviderAdapterProtocolError,
  ProviderAdapterSessionStoppedError,
  ProviderAdapterV2Error,
} from "../ProviderAdapter.ts";
export type {
  ProviderAdapterV2Continuation,
  ProviderAdapterV2StreamEvent,
  ProviderAdapterFailureReason,
  ProviderAdapterV2OpenSessionInput,
  ProviderAdapterV2EnsureThreadInput,
  ProviderAdapterV2SteerInput,
  ProviderAdapterV2InterruptInput,
  ProviderAdapterV2RuntimeRequestResponseInput,
  ProviderAdapterV2ReadThreadSnapshotInput,
  ProviderAdapterV2RollbackTarget,
  ProviderAdapterV2RollbackThreadInput,
  ProviderAdapterV2ForkThreadInput,
  ProviderAdapterV2HistoricalContext,
  ProviderAdapterV2McpTool,
  ProviderAdapterV2McpCallToolResult,
  ProviderAdapterV2McpApps,
  ProviderAdapterV2McpSignIn,
  ProviderAdapterV2SubagentOutcome,
} from "../ProviderAdapter.ts";

export const ProviderAdapterV2Event = Native.makeProviderAdapterV2Event({
  appThread: OrchestrationV2AppThread,
  subagent: OrchestrationV2Subagent,
  message: OrchestrationV2ConversationMessage,
  turnItem: OrchestrationV2TurnItem,
});
export type ProviderAdapterV2Event = typeof ProviderAdapterV2Event.Type;

export interface ProviderAdapterV2Protocol extends Native.ProviderAdapterV2Protocol {
  readonly appThread: OrchestrationV2AppThread;
  readonly message: OrchestrationV2ConversationMessage;
  readonly event: ProviderAdapterV2Event;
}
export type ProviderAdapterV2TurnInput =
  Native.ProviderAdapterV2TurnInput<ProviderAdapterV2Protocol>;
export type ProviderAdapterV2ResumeTurnInput =
  Native.ProviderAdapterV2ResumeTurnInput<ProviderAdapterV2Protocol>;
export const resumeTurnInput = Native.resumeTurnInput<ProviderAdapterV2Protocol>;
export type ProviderAdapterV2ThreadSnapshot =
  Native.ProviderAdapterV2ThreadSnapshot<ProviderAdapterV2Protocol>;
export type ProviderAdapterV2EventSubscription =
  Native.ProviderAdapterV2EventSubscription<ProviderAdapterV2Protocol>;
export type ProviderAdapterV2SessionRuntime =
  Native.ProviderAdapterV2SessionRuntime<ProviderAdapterV2Protocol>;
export type ProviderAdapterV2Service = Native.ProviderAdapterV2Service<ProviderAdapterV2Protocol>;

export class ProviderAdapterV2 extends Context.Service<
  ProviderAdapterV2,
  ProviderAdapterV2Service
>()("@t3tools/provider-core/server/single-server/ProviderAdapter/ProviderAdapterV2") {}
