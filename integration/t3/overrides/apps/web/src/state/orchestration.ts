import {
  createCommand,
  createRpcCommand,
  createRpcQueryAtomFamily,
  createRpcSubscriptionAtomFamily,
  createSubscriptionAtomFamily,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/single-server";
import { connectionAtomRuntime } from "../connection/runtime";
const base = {
  threadTitles: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:orchestration:thread-titles",
    tag: ORCHESTRATION_V2_WS_METHODS.getThreadTitles,
    staleTimeMs: 0,
    idleTtlMs: 0,
  }),
  dispatchCommand: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:orchestration-v2:dispatch-command",
    tag: ORCHESTRATION_V2_WS_METHODS.dispatchCommand,
  }),
  shell: createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "server-data:orchestration-v2:shell",
    tag: ORCHESTRATION_V2_WS_METHODS.subscribeShell,
  }),
  thread: createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "server-data:orchestration-v2:thread",
    tag: ORCHESTRATION_V2_WS_METHODS.subscribeThread,
    idleTtlMs: 0,
  }),
  commandOutput: createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "server-data:orchestration-v2:command-output",
    tag: ORCHESTRATION_V2_WS_METHODS.subscribeCommandOutput,
  }),
  promptSuggestion: createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "server-data:orchestration-v2:prompt-suggestion",
    tag: ORCHESTRATION_V2_WS_METHODS.subscribePromptSuggestion,
    idleTtlMs: 0,
  }),
  workflowScript: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:orchestration:workflow-script",
    tag: ORCHESTRATION_V2_WS_METHODS.getWorkflowScript,
    staleTimeMs: 300_000,
    idleTtlMs: 300_000,
  }),
  nativeChildWork: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:orchestration:native-child-work",
    tag: ORCHESTRATION_V2_WS_METHODS.getNativeChildWork,
    staleTimeMs: 0,
    idleTtlMs: 0,
  }),
  stopWorkflow: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:orchestration:stop-workflow",
    tag: ORCHESTRATION_V2_WS_METHODS.stopWorkflow,
  }),
  forceStopThread: createRpcCommand(connectionAtomRuntime, {
    label: "server-data:orchestration:force-stop-thread",
    tag: ORCHESTRATION_V2_WS_METHODS.forceStopThread,
  }),
  threadFind: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:orchestration:thread-find",
    tag: ORCHESTRATION_V2_WS_METHODS.searchThread,
    staleTimeMs: 0,
    idleTtlMs: 0,
  }),
  threadFindProgressive: createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "server-data:orchestration:thread-find-progressive",
    tag: ORCHESTRATION_V2_WS_METHODS.searchThreadStream,
    completeWhen: (result) => result.complete !== false,
    idleTtlMs: 0,
  }),
  threadSearch: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:orchestration:thread-search",
    tag: ORCHESTRATION_V2_WS_METHODS.searchThreads,
    staleTimeMs: 0,
    idleTtlMs: 0,
  }),
  archivedShellSnapshot: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:orchestration:archived-shell-snapshot",
    tag: ORCHESTRATION_V2_WS_METHODS.getArchivedShellSnapshot,
    refreshTrigger: () => Atom.make((get) => get(serverShell.stateValueAtom).removedAt),
  }),
  threadFamily: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "server-data:orchestration:thread-family-for-delete",
    tag: ORCHESTRATION_V2_WS_METHODS.getThreadFamily,
    staleTimeMs: 0,
    idleTtlMs: 0,
  }),
};

import { subscribe } from "@t3tools/client-runtime/single-server/rpc";
import {
  ORCHESTRATION_PROTOCOL_HEADER,
  ORCHESTRATION_PROTOCOL_VERSION_TEXT,
} from "@t3tools/contracts";
import {
  OrchestrationV2ThreadTranscript,
  type OrchestrationV2GetTurnItemInput,
  type ThreadId,
} from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { HttpClient, HttpClientRequest } from "effect/http";
import { Atom } from "effect/reactivity";
import {
  EMPTY_COMMAND_OUTPUT,
  applyCommandOutputFrame,
  type CommandOutputView,
} from "./commandOutput";
import { serverShell } from "./shell";
const turnItemLive = createRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "thread:turn-item",
  tag: ORCHESTRATION_V2_WS_METHODS.getTurnItem,
  staleTimeMs: 60000,
  idleTtlMs: 60000,
});
const turnItemSettled = createRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "thread:turn-item:settled",
  tag: ORCHESTRATION_V2_WS_METHODS.getTurnItem,
  staleTimeMs: Number.POSITIVE_INFINITY,
  idleTtlMs: 5 * 60000,
});
const refreshThreadLookup = (input: { readonly threadIds: ReadonlyArray<ThreadId> }) =>
  Atom.make((get) =>
    Math.max(
      -1,
      ...input.threadIds.map((id) => get(serverShell.stateValueAtom).removedAt.get(id) ?? -1),
    ),
  );
const commandOutput = createSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "thread:command-output",
  idleTtlMs: 0,
  completedTtlMs: 5 * 60000,
  completeWhen: (view: CommandOutputView) => !view.running,
  subscribe: (input: Parameters<typeof base.commandOutput>[0]) =>
    subscribe(ORCHESTRATION_V2_WS_METHODS.subscribeCommandOutput, input).pipe(
      Stream.scan(() => EMPTY_COMMAND_OUTPUT, applyCommandOutputFrame),
      Stream.filter((view) => view !== EMPTY_COMMAND_OUTPUT),
    ),
});
export class ThreadTranscriptHttpError extends Schema.TaggedError<
  ThreadTranscriptHttpError,
  { readonly brand: unique symbol }
>()("ThreadTranscriptHttpError", { status: Schema.Number }) {
  override get message(): string {
    return `Thread transcript request failed (${this.status}).`;
  }
}

export const orchestration = {
  ...base,
  threadTitles: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "thread:titles",
    tag: ORCHESTRATION_V2_WS_METHODS.getThreadTitles,
    refreshTrigger: refreshThreadLookup,
    staleTimeMs: 0,
    idleTtlMs: 0,
  }),
  threadLinkMetadata: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "thread:link-metadata",
    tag: ORCHESTRATION_V2_WS_METHODS.getThreadLinkMetadata,
    staleTimeMs: 0,
    idleTtlMs: 0,
    refreshTrigger: refreshThreadLookup,
  }),
  threadTranscript: createCommand(connectionAtomRuntime, {
    label: "thread:transcript",
    execute: Effect.fn("ThreadTranscript.read")(function* (input: { threadId: ThreadId }) {
      const client = yield* HttpClient.HttpClient;
      const url = new URL(
        `/api/orchestration/threads/${encodeURIComponent(input.threadId)}/transcript`,
        window.location.origin,
      );
      const response = yield* client
        .execute(
          HttpClientRequest.get(url, {
            headers: { [ORCHESTRATION_PROTOCOL_HEADER]: ORCHESTRATION_PROTOCOL_VERSION_TEXT },
          }),
        )
        .pipe(Effect.timeout("20 seconds"));
      if (response.status !== 200)
        return yield* new ThreadTranscriptHttpError({ status: response.status });
      return yield* response.json.pipe(
        Effect.flatMap(
          Schema.decodeUnknownEffect(Schema.toCodecJson(OrchestrationV2ThreadTranscript)),
        ),
      );
    }),
  }),
  turnItem: (input: OrchestrationV2GetTurnItemInput) =>
    input.revision === undefined || input.revision === "live"
      ? turnItemLive(input)
      : turnItemSettled(input),
  commandOutput,
  v2: {
    dispatchCommand: base.dispatchCommand,
    shell: base.shell,
    thread: base.thread,
    commandOutput,
    promptSuggestion: base.promptSuggestion,
  },
};
export const threadTitlesRead = createRpcCommand(connectionAtomRuntime, {
  label: "thread:read-titles",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadTitles,
});
