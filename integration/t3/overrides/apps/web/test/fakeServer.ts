import { SubmissionRequest } from "@paperkite/contracts/submissions";
import type { Application } from "@t3tools/contracts/single-server/applications";
// Product browser fixture at the descriptor/fetch and RpcSessionFactory boundaries.
// Each installation owns its config, revisions, RPC gates and subscription queues.
import { AuthEnvironmentMaintainScope } from "@t3tools/contracts";
import {
  EventId,
  MessageId,
  NodeId,
  OrchestrationV2DispatchCommandError,
  ORCHESTRATION_PROTOCOL_VERSION,
  ORCHESTRATION_V2_WS_METHODS,
  ProjectId,
  ProviderInstanceId,
  RunId,
  RuntimeRequestId,
  ServerConfig,
  ServerInfo,
  ThreadId,
  TurnItemId,
  WS_METHODS,
  type AssetCreateUrlResult,
  type ModelSelection,
  type OrchestrationProjectShell,
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2ProviderThread,
  type OrchestrationV2Run,
  type OrchestrationV2ShellStreamItem,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2ThreadShell,
  OrchestrationV2ThreadStreamItem,
  type OrchestrationV2TurnItem,
  type TerminalMetadataStreamEvent,
  type ResolvedKeybindingsConfig,
} from "@t3tools/contracts/single-server";
import {
  ConnectionError,
  type PreparedConnection,
} from "@t3tools/client-runtime/single-server/model";
import type { ProtocolClient, RpcSession } from "@t3tools/client-runtime/single-server/session";
import type {
  RpcInput,
  RpcSuccess,
  RpcFailure,
  RpcUnaryTag,
  RpcStreamTag,
  RpcStreamValue,
  RpcStreamFailure,
} from "@t3tools/client-runtime/single-server/rpc";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { RpcClient } from "effect/rpc";
import { WsRpcGroup } from "@t3tools/contracts/single-server";
import { APP_VERSION } from "~/branding";
import { appAtomRegistry } from "~/rpc/atomRegistry";

export const PROJECT_ID = ProjectId.make("project-render");
const CODEX = ProviderInstanceId.make("codex");
const MODEL = { instanceId: CODEX, model: "gpt-5.4" };
const AT = DateTime.makeUnsafe("2026-03-17T19:12:28.000Z");
const CODEX_PROVIDER = {
  instanceId: CODEX,
  driver: "codex",
  enabled: true,
  installed: true,
  version: "1.0.0",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-03-17T19:12:28.000Z",
  models: ["gpt-5.4", "gpt-5.5"].map((slug) => ({
    slug,
    name: slug === "gpt-5.4" ? "GPT-5.4" : "GPT-5.5",
    isCustom: false,
    capabilities: null,
  })),
};
const encodeServerInfo = Schema.encodeSync(ServerInfo);
const decodeServerInfo = Schema.decodeSync(ServerInfo);
const decodeServerConfig = Schema.decodeUnknownSync(ServerConfig);
const isSubmissionRequest = Schema.is(SubmissionRequest);
const descriptor = decodeServerInfo({
  label: "Product test server",
  platform: { os: "linux", arch: "x64" },
  serverVersion: APP_VERSION,
  orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
  capabilities: {
    git: false,
    github: false,
    sourceControl: false,
    pairing: false,
    additionalEnvironments: false,
    repositoryIdentity: false,
    issues: false,
    pullRequests: false,
    sideChats: true,
    freshContext: true,
    attachmentUploads: true,
    questionAttachments: true,
    inlineMessageContext: true,
    fileAttachments: { maxUploadBytes: 10_000_000 },
  },
});
const project: OrchestrationProjectShell = {
  id: PROJECT_ID,
  title: "render",
  workspaceRoot: "/workspace/render",
  repositoryIdentity: null,
  defaultModelSelection: null,
  scripts: [],
  createdAt: "2026-03-17T19:12:28.000Z",
  updatedAt: "2026-03-17T19:12:28.000Z",
};
export function makeServerConfig(options: FakeServerOptions = {}): ServerConfig {
  return {
    ...decodeServerConfig({
      environment:
        options.serverBrowser === undefined
          ? descriptor
          : {
              ...descriptor,
              capabilities: { ...descriptor.capabilities, serverBrowser: options.serverBrowser },
            },
      auth: {
        policy: "unsafe-no-auth",
        bootstrapMethods: [],
        sessionMethods: [],
        sessionCookieName: "paperkite-no-session",
        serverUpdateScope: AuthEnvironmentMaintainScope,
      },
      cwd: project.workspaceRoot,
      keybindingsConfigPath: "/workspace/keybindings.json",
      keybindings: [],
      issues: [],
      providers: options.providers ?? [CODEX_PROVIDER],
      availableEditors: [],
      observability: {
        logsDirectoryPath: "/workspace/logs",
        localTracingEnabled: false,
        otlpTracesEnabled: false,
        otlpMetricsEnabled: false,
      },
      settings: {},
      threadSnapshotPagination: true,
      threadResumeCompletionMarker: true,
      shellResumeCompletionMarker: true,
      shellThreadFamilies: true,
    }),
    keybindings: options.keybindings ?? DEFAULT_RESOLVED_KEYBINDINGS,
  };
}

const base = (threadId: ThreadId, runId: RunId, id: string, ordinal: number) => ({
  id: TurnItemId.make(id),
  threadId,
  runId,
  nodeId: null,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal,
  status: "completed" as const,
  title: null,
  startedAt: AT,
  completedAt: AT,
  updatedAt: AT,
});

function userItem(threadId: ThreadId, runId: RunId, id: string, ordinal: number, text: string) {
  return {
    ...base(threadId, runId, id, ordinal),
    type: "user_message",
    messageId: MessageId.make(id),
    text,
    attachments: [],
    inputIntent: "turn_start",
    createdBy: "user",
    creationSource: "web",
  } satisfies OrchestrationV2TurnItem;
}

export function assistantItem(
  threadId: ThreadId,
  runId: RunId,
  id: string,
  ordinal: number,
  text: string,
  streaming = false,
) {
  return {
    ...base(threadId, runId, id, ordinal),
    type: "assistant_message",
    messageId: MessageId.make(id),
    text,
    streaming,
    ...(streaming ? { status: "running" as const, completedAt: null } : {}),
  } satisfies OrchestrationV2TurnItem;
}

function run(
  threadId: ThreadId,
  id: RunId,
  ordinal: number,
  userMessageId: string,
  modelSelection: ModelSelection = MODEL,
) {
  return {
    id,
    threadId,
    ordinal,
    providerInstanceId: modelSelection.instanceId,
    modelSelection,
    providerThreadId: null,
    userMessageId: MessageId.make(userMessageId),
    rootNodeId: null,
    activeAttemptId: null,
    status: "completed",
    requestedAt: AT,
    startedAt: AT,
    completedAt: AT,
    checkpointId: null,
    contextHandoffId: null,
  } satisfies OrchestrationV2Run;
}

export interface FakeThread {
  readonly projectId?: ProjectId;
  /** Makes this a side chat of that thread. */
  readonly sideChatOf?: ThreadId;
  /** Makes this a subagent the provider started under that thread, which takes no messages. */
  readonly providerSubagentOf?: ThreadId;
  /** Makes this an older settled thread the shell leaves out; only its family read returns it. */
  readonly olderSettled?: true;
  readonly id: ThreadId;
  readonly title: string;
  /** Defaults to GPT-5.4 on Codex. */
  readonly modelSelection?: ModelSelection;
  /** The first is the thread's active provider thread. */
  readonly providerThreads?: ReadonlyArray<OrchestrationV2ProviderThread>;
  readonly checkpoints?: OrchestrationV2ThreadProjection["checkpoints"];
  readonly issues?: OrchestrationV2ThreadShell["issues"];
  readonly tags?: OrchestrationV2ThreadShell["tags"];
  readonly runs: ReadonlyArray<OrchestrationV2Run>;
  readonly items: ReadonlyArray<OrchestrationV2TurnItem>;
  readonly runtimeRequests?: OrchestrationV2ThreadProjection["runtimeRequests"];
}

/** A thread of `turns` user prompts, each answered in markdown with a list and inline code. */
export function threadWithHistory(
  name: string,
  turns: number,
  modelSelection: ModelSelection = MODEL,
): FakeThread {
  const id = ThreadId.make(name);
  const runs: OrchestrationV2Run[] = [];
  const items: OrchestrationV2TurnItem[] = [];
  for (let turn = 0; turn < turns; turn++) {
    const runId = RunId.make(`${name}-run-${turn}`);
    runs.push(run(id, runId, turn + 1, `${name}-user-${turn}`, modelSelection));
    items.push(
      userItem(id, runId, `${name}-user-${turn}`, turn * 2, `${name}: question ${turn}`),
      assistantItem(
        id,
        runId,
        `${name}-assistant-${turn}`,
        turn * 2 + 1,
        `Answer ${turn} for ${name}.\n\n- checked \`Sidebar.tsx\`\n- ran the tests\n\n` +
          "The width is now `clamp(next, MIN_WIDTH, MAX_WIDTH)`, so the layout no longer jumps.",
      ),
    );
  }
  return { id, title: `Thread ${name}`, modelSelection, runs, items };
}

/** A one-turn thread whose agent waits on an answer to one question. */
export function threadWithQuestion(name: string, question: string): FakeThread {
  const thread = threadWithHistory(name, 1);
  const requestId = RuntimeRequestId.make(`${name}-request`);
  return {
    ...thread,
    items: [
      ...thread.items,
      {
        ...base(thread.id, RunId.make(`${name}-run-0`), `${name}-question`, 2),
        type: "user_input_request",
        requestId,
        responseMode: "message",
        questions: [
          {
            id: "choice",
            header: "Choice",
            question,
            required: true,
            allowCustomAnswer: false,
            options: [{ label: "Continue", value: "continue", description: "Resume work" }],
          },
        ],
      },
    ],
    runtimeRequests: [
      {
        id: requestId,
        nodeId: NodeId.make(`${name}-node`),
        providerTurnId: null,
        nativeRequestRef: null,
        kind: "user_input",
        status: "pending",
        responseCapability: { type: "message" },
        createdAt: AT,
        resolvedAt: null,
      },
    ],
  };
}

const parentOf = (thread: FakeThread) => thread.sideChatOf ?? thread.providerSubagentOf;

export function shellOf(thread: FakeThread): OrchestrationV2ThreadShell {
  const latest = thread.runs.at(-1);
  const modelSelection = thread.modelSelection ?? MODEL;
  return {
    id: thread.id,
    projectId: thread.projectId ?? PROJECT_ID,
    title: thread.title,
    providerInstanceId: modelSelection.instanceId,
    modelSelection,
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    activeProviderThreadId: thread.providerThreads?.[0]?.id ?? null,
    ...(thread.issues === undefined ? {} : { issues: thread.issues }),
    ...(thread.tags === undefined ? {} : { tags: thread.tags }),
    lineage: {
      rootThreadId: parentOf(thread) ?? thread.id,
      parentThreadId: parentOf(thread) ?? null,
      relationshipToParent: thread.providerSubagentOf ? "subagent" : null,
      ...(thread.sideChatOf ? { sideChat: true } : {}),
    },
    forkedFrom: null,
    createdBy: thread.providerSubagentOf ? "agent" : "user",
    creationSource: thread.providerSubagentOf ? "provider" : "web",
    latestRunId: latest?.id ?? null,
    activeRunId: latest?.status === "running" ? latest.id : null,
    // Idle reads as waiting on the user, which shows a per-second duration in the sidebar.
    status: latest?.status === "running" ? "running" : latest ? "completed" : "idle",
    pendingRuntimeRequest: null,
    latestVisibleMessage: null,
    latestUserMessageAt: AT,
    hasActionableProposedPlan: false,
    itemCount: thread.items.length,
    visibleItemCount: thread.items.length,
    createdAt: AT,
    updatedAt: AT,
    archivedAt: null,
    settledOverride: thread.olderSettled ? "settled" : null,
    settledAt: thread.olderSettled ? AT : null,
    lastVisitedAt: AT,
    deletedAt: null,
  };
}

export function projectionOf(thread: FakeThread): OrchestrationV2ThreadProjection {
  const shell = shellOf(thread);
  const visibleTurnItems: OrchestrationV2ProjectedTurnItem[] = thread.items.map(
    (item, position) => ({
      position,
      visibility: "local",
      sourceThreadId: thread.id,
      sourceItemId: item.id,
      item,
    }),
  );
  return {
    thread: {
      id: shell.id,
      projectId: shell.projectId,
      title: shell.title,
      providerInstanceId: shell.providerInstanceId,
      modelSelection: shell.modelSelection,
      runtimeMode: shell.runtimeMode,
      interactionMode: shell.interactionMode,
      branch: shell.branch,
      worktreePath: shell.worktreePath,
      activeProviderThreadId: shell.activeProviderThreadId,
      lineage: shell.lineage,
      forkedFrom: null,
      createdBy: shell.createdBy,
      creationSource: shell.creationSource,
      createdAt: AT,
      updatedAt: AT,
      archivedAt: null,
      settledOverride: shell.settledOverride,
      settledAt: shell.settledAt,
      lastVisitedAt: AT,
      deletedAt: null,
    },
    runs: [...thread.runs],
    attempts: [],
    nodes: [],
    subagents: [],
    providerSessions: [],
    providerThreads: [...(thread.providerThreads ?? [])],
    providerTurns: [],
    runtimeRequests: [...(thread.runtimeRequests ?? [])],
    messages: [],
    plans: [],
    turnItems: [...thread.items],
    checkpointScopes: [],
    checkpoints: [...(thread.checkpoints ?? [])],
    contextHandoffs: [],
    contextTransfers: [],
    visibleTurnItems,
    updatedAt: AT,
  };
}

type RpcTag = keyof ProtocolClient & string;
type OrchestrationV2Command = RpcInput<typeof ORCHESTRATION_V2_WS_METHODS.dispatchCommand>;
type RpcHandlers = {
  [Tag in RpcUnaryTag]?: (
    input: RpcInput<Tag>,
  ) => Effect.Effect<Exclude<RpcSuccess<Tag>, void>, RpcFailure<Tag>>;
} & {
  [Tag in RpcStreamTag]?: (
    input: RpcInput<Tag>,
  ) => Stream.Stream<RpcStreamValue<Tag>, RpcStreamFailure<Tag>>;
};
export type RpcHandler<Tag extends RpcTag> = NonNullable<RpcHandlers[Tag]>;
type ThreadEvent = Extract<OrchestrationV2ThreadStreamItem, { readonly kind: "event" }>["event"];
export type ThreadEventInput = {
  [T in ThreadEvent["type"]]: Pick<Extract<ThreadEvent, { readonly type: T }>, "type" | "payload">;
}[ThreadEvent["type"]];
export interface FakeServerOptions {
  readonly emptyWorkspace?: boolean;
  readonly setupRequest?: (request: Request) => Promise<Response>;
  readonly documentRequest?: (request: Request) => Promise<Response>;
  readonly applicationRequest?: (request: Request) => Promise<Response>;
  readonly applications?: readonly Application[];
  readonly acceptCommands?: boolean;
  readonly serverBrowser?: boolean;
  readonly extraProjects?: ReadonlyArray<Pick<OrchestrationProjectShell, "id" | "title">>;
  readonly holdCommand?: (command: OrchestrationV2Command) => boolean;
  readonly keybindings?: ResolvedKeybindingsConfig;
  readonly providers?: ReadonlyArray<ServerConfig["providers"][number]>;
}
const json = (body: unknown, status = 200) => Response.json(body, { status });

class FakeServer implements AsyncDisposable {
  readonly handlers: RpcHandlers;
  readonly unansweredRequests: string[] = [];
  readonly commands: OrchestrationV2Command[] = [];
  readonly httpRequests: string[] = [];
  readonly targets: PreparedConnection[] = [];
  readonly threadSubscribers = new Map<
    ThreadId,
    Set<Queue.Queue<OrchestrationV2ThreadStreamItem>>
  >();
  readonly shellSubscribers = new Set<Queue.Queue<OrchestrationV2ShellStreamItem>>();
  readonly configSubscribers = new Set<
    Queue.Queue<import("@t3tools/contracts/single-server").ServerConfigStreamEvent>
  >();
  readonly pendingAssets: Array<Deferred.Deferred<AssetCreateUrlResult>> = [];
  readonly shutdown = Deferred.makeUnsafe<void>();
  readonly pendingCommands: Array<{
    command: OrchestrationV2Command;
    reply: Deferred.Deferred<never, OrchestrationV2DispatchCommandError>;
  }> = [];
  readonly closeWaits = new Set<Promise<void>>();
  readonly streamCloseWaits = new Set<Promise<void>>();
  readonly closed = new Set<Deferred.Deferred<never, ConnectionError>>();
  readonly originalFetch = globalThis.fetch;
  readonly fetch: typeof globalThis.fetch;
  config: ServerConfig;
  threads: ReadonlyArray<FakeThread>;
  sequence = 1;
  disposed = false;

  launch(thread: FakeThread) {
    this.threads = [...this.threads, thread];
    const sequence = ++this.sequence;
    return Effect.forEach(
      this.shellSubscribers,
      (queue) =>
        Queue.offer(queue, {
          kind: "thread.updated",
          sequence,
          location: "active",
          thread: shellOf(thread),
        }),
      { discard: true },
    ).pipe(
      Effect.as({
        threadId: thread.id,
        projection: projectionOf(thread),
        resumed: false,
        sequence,
      }),
    );
  }

  constructor(
    fixtures: ReadonlyArray<FakeThread>,
    readonly options: FakeServerOptions,
  ) {
    this.threads = fixtures;
    this.config = makeServerConfig(options);
    this.fetch = async (input, init) => {
      const url = new URL(
        input instanceof Request ? input.url : String(input),
        window.location.href,
      );
      if (url.origin !== window.location.origin && !["blob:", "data:"].includes(url.protocol))
        throw new Error(`Unexpected external test request: ${url.origin}`);
      if (url.origin === window.location.origin) {
        this.httpRequests.push(url.pathname);
        if (url.pathname === "/api/paperkite/setup") {
          if (options.setupRequest) return options.setupRequest(new Request(url, init));
          return json({
            state: options.applications?.length ? "existing" : "completed",
            profile: false,
            signature: false,
            cv: false,
            cover: false,
            pendingImport: false,
            preparing: false,
          });
        }
        if (url.pathname === "/api/paperkite/documents" && options.documentRequest)
          return options.documentRequest(new Request(url, init));
        if (url.pathname === "/api/paperkite/submissions" && options.applications) {
          const request = new Request(input instanceof Request ? input : url, init);
          const body: unknown = await request.json();
          if (
            isSubmissionRequest(body) &&
            body.action === "list" &&
            options.applications.some((app) => app.id === body.applicationId)
          )
            return json({ type: "state", entries: [], packages: [] });
        }
        if (
          url.pathname === "/api/paperkite/applications/preparations" &&
          !options.applicationRequest
        )
          return json({ postings: [], letters: [] });
        if (
          options.applicationRequest &&
          url.pathname.startsWith("/api/paperkite/applications") &&
          (url.pathname !== "/api/paperkite/applications" ||
            init?.method === "POST" ||
            !options.applications)
        )
          return options.applicationRequest(new Request(url, init));
        if (url.pathname === "/api/paperkite/applications" && options.applications)
          return json(options.applications);
        if (url.pathname === "/.well-known/t3/environment")
          return json(encodeServerInfo(this.config.environment));
        // Real snapshot loaders exercise their documented RPC fallback. No auth/catalog endpoint exists.
        if (/^\/(api|oauth|\.well-known)\//.test(url.pathname)) return json({}, 404);
      }
      return this.originalFetch(input, init);
    };
    this.handlers = {
      [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: (command) =>
        Effect.suspend(() => {
          this.commands.push(command);
          if (options.acceptCommands && !options.holdCommand?.(command)) {
            if (command.type === "thread.model-selection.set") {
              const thread = this.threads.find((thread) => thread.id === command.threadId);
              if (!thread) throw new Error("Model selection targets an unknown fixture thread");
              const updated = { ...thread, modelSelection: command.modelSelection };
              this.threads = this.threads.map((thread) =>
                thread.id === updated.id ? updated : thread,
              );
              this.sequence += 1;
              const item: OrchestrationV2ThreadStreamItem = {
                kind: "event",
                sequence: this.sequence,
                event: {
                  id: EventId.make(`event-${this.sequence}`),
                  threadId: updated.id,
                  occurredAt: AT,
                  type: "thread.model-selection-updated",
                  payload: projectionOf(updated).thread,
                },
              };
              return Effect.all([
                Effect.forEach(
                  this.shellSubscribers,
                  (queue) =>
                    Queue.offer(queue, {
                      kind: "thread.updated",
                      sequence: this.sequence,
                      location: "active",
                      thread: shellOf(updated),
                    }),
                  { discard: true },
                ),
                Effect.forEach(
                  this.threadSubscribers.get(updated.id) ?? [],
                  (queue) => Queue.offer(queue, item),
                  { discard: true },
                ),
              ]).pipe(Effect.as({ sequence: this.sequence }));
            }
            if (
              command.type === "thread.create" ||
              (command.type === "thread.fork" && command.sideChat)
            ) {
              const created: FakeThread =
                command.type === "thread.create"
                  ? {
                      id: command.threadId,
                      title: command.title,
                      projectId: command.projectId,
                      modelSelection: command.modelSelection,
                      runs: [],
                      items: [],
                    }
                  : {
                      id: command.targetThreadId,
                      title: command.title ?? "Side chat",
                      sideChatOf: command.sourceThreadId,
                      runs: [],
                      items: [],
                    };
              return this.launch(created).pipe(Effect.map(({ sequence }) => ({ sequence })));
            }
            if (options.applications && command.type === "thread.delete") {
              this.threads = this.threads.filter((entry) => entry.id !== command.threadId);
              const sequence = ++this.sequence;
              return Effect.forEach(
                this.shellSubscribers,
                (queue) =>
                  Queue.offer(queue, {
                    kind: "thread.removed",
                    sequence,
                    location: "active",
                    threadId: command.threadId,
                  }),
                { discard: true },
              ).pipe(Effect.as({ sequence }));
            }
            return Effect.succeed({ sequence: this.sequence + 1 });
          }
          const reply = Deferred.makeUnsafe<never, OrchestrationV2DispatchCommandError>();
          this.pendingCommands.push({ command, reply });
          return Deferred.await(reply);
        }),
      [WS_METHODS.assetsCreateUrl]: () =>
        Effect.suspend(() => {
          const reply = Deferred.makeUnsafe<AssetCreateUrlResult>();
          this.pendingAssets.push(reply);
          return Deferred.await(reply);
        }),
      [WS_METHODS.subscribeTerminalMetadata]: () =>
        this.subscribe<TerminalMetadataStreamEvent>(() => [{ type: "snapshot", terminals: [] }]),
      [ORCHESTRATION_V2_WS_METHODS.subscribeShell]: () =>
        this.subscribe<OrchestrationV2ShellStreamItem>(
          () => [
            {
              kind: "snapshot",
              snapshot: {
                schemaVersion: 1,
                snapshotSequence: this.sequence,
                projects: [
                  ...(options.emptyWorkspace ? [] : [project]),
                  ...(this.options.extraProjects ?? []).map((extra) => ({
                    ...project,
                    ...extra,
                    workspaceRoot: `/workspace/${extra.title}`,
                  })),
                ],
                threads: this.threads.filter((t) => !t.olderSettled).map(shellOf),
                archivedThreads: [],
              },
            },
            { kind: "synchronized" },
          ],
          this.shellSubscribers,
        ),
      [ORCHESTRATION_V2_WS_METHODS.subscribeThread]: ({ threadId }) => {
        const thread = this.threads.find((t) => t.id === threadId);
        if (!thread) return Stream.never;
        let subscribers = this.threadSubscribers.get(threadId);
        if (!subscribers) this.threadSubscribers.set(threadId, (subscribers = new Set()));
        return this.subscribe<OrchestrationV2ThreadStreamItem>(
          () => [
            { kind: "snapshot", snapshotSequence: this.sequence, projection: projectionOf(thread) },
            { kind: "synchronized" },
          ],
          subscribers,
        );
      },
      [ORCHESTRATION_V2_WS_METHODS.getThreadFamily]: ({ threadId }) => {
        const rootOf = (thread: FakeThread) => parentOf(thread) ?? thread.id;
        const requested = this.threads.find((t) => t.id === threadId);
        return Effect.succeed({
          snapshotSequence: this.sequence,
          threads: requested
            ? this.threads.filter((t) => rootOf(t) === rootOf(requested)).map(shellOf)
            : [],
        });
      },
      [WS_METHODS.subscribeServerConfig]: () =>
        this.subscribe(
          () => [{ version: 1, type: "snapshot", config: this.config }],
          this.configSubscribers,
        ),
    };
  }

  subscribe<A>(first: () => ReadonlyArray<A>, subscribers?: Set<Queue.Queue<A>>) {
    return Stream.unwrap(
      Effect.gen({ self: this }, function* () {
        if (this.disposed) return yield* Effect.interrupt;
        const done = Promise.withResolvers<void>();
        this.streamCloseWaits.add(done.promise);
        const queue = yield* Queue.unbounded<A>();
        yield* Effect.sync(() => {
          Queue.offerAllUnsafe(queue, first());
        });
        subscribers?.add(queue);
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            subscribers?.delete(queue);
            this.streamCloseWaits.delete(done.promise);
            done.resolve();
          }),
        );
        return Stream.fromQueue(queue);
      }),
    ).pipe(Stream.interruptWhen(Deferred.await(this.shutdown)));
  }

  connect(connection: PreparedConnection) {
    return Effect.gen({ self: this }, function* () {
      if (this.disposed)
        return yield* new ConnectionError({ message: "Test server disposed", blocked: true });
      this.targets.push(connection);
      const done = Promise.withResolvers<void>();
      this.closeWaits.add(done.promise);
      const closed = yield* Deferred.make<never, ConnectionError>();
      this.closed.add(closed);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          this.closed.delete(closed);
          this.closeWaits.delete(done.promise);
          done.resolve();
        }),
      );
      // A genuine generated client owns unanswered calls and interrupts them with its scope.
      const pending = yield* RpcClient.makeNoSerialization(WsRpcGroup, {
        onFromClient: ({ message }) =>
          Effect.sync(() => {
            if (message._tag === "Request") this.unansweredRequests.push(message.tag);
          }),
        disableTracing: true,
      });
      const client: ProtocolClient = new Proxy(pending.client, {
        get: (target, method) => {
          if (typeof method === "string" && isRpcTag(method))
            return this.handlers[method] ?? target[method];
          return undefined;
        },
      });
      const session: RpcSession = {
        client,
        initialConfig: Effect.sync(() => this.config),
        subscribeServerConfig: () =>
          this.subscribe(
            () => [{ version: 1, type: "snapshot", config: this.config }],
            this.configSubscribers,
          ),
        ready: Effect.void,
        probe: Effect.void,
        inboundFrames: Effect.succeed(0),
        closed: Deferred.await(closed),
      };
      return session;
    });
  }

  async [Symbol.asyncDispose]() {
    if (this.disposed) return;
    this.disposed = true;
    if (active.current === this) active.current = null;
    if (globalThis.fetch === fetchFromActiveServer) globalThis.fetch = this.originalFetch;
    const closing = [...this.closeWaits, ...this.streamCloseWaits];
    await Effect.runPromise(
      Effect.all([
        Deferred.succeed(this.shutdown, undefined),
        Effect.forEach(
          this.closed,
          (closed) =>
            Deferred.fail(
              closed,
              new ConnectionError({ message: "Test server closed", blocked: true }),
            ),
          { discard: true },
        ),
        Effect.forEach(this.pendingAssets, (reply) => Deferred.interrupt(reply), { discard: true }),
        Effect.forEach(this.pendingCommands, ({ reply }) => Deferred.interrupt(reply), {
          discard: true,
        }),
      ]),
    );
    appAtomRegistry.reset();
    await Promise.all(closing);
    this.pendingAssets.length = 0;
    this.pendingCommands.length = 0;
    this.commands.length = 0;
  }
}
function isRpcTag(method: string): method is RpcTag {
  return WsRpcGroup.requests.has(method);
}
const active: { current: FakeServer | null } = { current: null };
// Effect caches the first fetch reference. Route it to the fixture for the current test.
const fetchFromActiveServer: typeof globalThis.fetch = async (input, init) =>
  current().fetch(input, init);
function current() {
  if (!active.current) throw new Error("Install the product test server first");
  return active.current;
}
export const fakeSessionFactory = {
  connect: (connection: PreparedConnection) =>
    Effect.suspend(() => {
      const server = active.current;
      return server
        ? server.connect(connection)
        : Effect.fail(
            new ConnectionError({ message: "No product test server installed", blocked: true }),
          );
    }),
};

export function installFakeServer(
  fixtures: ReadonlyArray<FakeThread>,
  options: FakeServerOptions = {},
): FakeServer {
  if (active.current)
    throw new Error("Dispose the previous product test server before installing another");
  appAtomRegistry.reset();
  const server = new FakeServer(fixtures, options);
  active.current = server;
  globalThis.fetch = fetchFromActiveServer;
  return server;
}
export function answerRpc<Tag extends RpcTag>(method: Tag, handler: RpcHandler<Tag>): Disposable {
  const server = current();
  const previous = server.handlers[method];
  server.handlers[method] = handler;
  return {
    [Symbol.dispose]: () => {
      if (server.handlers[method] !== handler) return;
      if (previous) server.handlers[method] = previous;
      else delete server.handlers[method];
    },
  };
}
export function dispatchedCommands(): ReadonlyArray<OrchestrationV2Command> {
  return current().commands;
}
export function hasPendingAssetUrl(): boolean {
  return current().pendingAssets.length > 0;
}
export async function answerAssetUrls(): Promise<void> {
  const server = current(),
    pending = server.pendingAssets.splice(0);
  for (const reply of pending)
    await Effect.runPromise(
      Deferred.succeed(reply, { relativeUrl: "/api/assets/fake", expiresAt: 4_102_444_800_000 }),
    );
}
export async function rejectPendingCommand(message: string): Promise<void> {
  const pending = current().pendingCommands.shift();
  if (!pending) throw new Error("No pending command");
  await Effect.runPromise(
    Deferred.fail(
      pending.reply,
      new OrchestrationV2DispatchCommandError({
        commandId: pending.command.commandId,
        commandType: pending.command.type,
        message,
      }),
    ),
  );
}
export async function emitThreadEvent(threadId: ThreadId, event: ThreadEventInput): Promise<void> {
  const server = current(),
    queues = server.threadSubscribers.get(threadId);
  if (!queues?.size) throw new Error(`No live product subscription for ${threadId}`);
  server.sequence += 1;
  const item: OrchestrationV2ThreadStreamItem = {
    kind: "event",
    sequence: server.sequence,
    event: { ...event, id: EventId.make(`event-${server.sequence}`), threadId, occurredAt: AT },
  };
  await Effect.runPromise(
    Effect.forEach(queues, (queue) => Queue.offer(queue, item), { discard: true }),
  );
}
