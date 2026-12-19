import { assert as TestAssert } from "@effect/vitest";
import { expect, test } from "vite-plus/test";
import * as Schema from "effect/Schema";
import { ThreadId } from "../baseSchemas.ts";
import * as S from "./server.ts";
import * as O from "./orchestration.ts";
import * as M from "./mcp.ts";
import * as P from "./preview.ts";
import * as W from "./workflow.ts";
import * as Settings from "./settings.ts";
import * as R from "./protocol.ts";
import * as H from "./http.ts";
import * as NativeO from "../orchestrationV2.ts";
import * as NativeRpc from "../rpc.ts";
import * as NativeSettings from "../settings.ts";

const decode = <A, I>(schema: Schema.Codec<A, I>) =>
  Schema.decodeUnknownSync(Schema.toCodecJson(schema));
const encode = <A, I>(schema: Schema.Codec<A, I>) => Schema.encodeSync(Schema.toCodecJson(schema));
// Endpoint collections erase concrete schema types; rebuild the actual AST, keeping every decoder/codec transformation.
const decodeUnknown = (schema: Schema.Top) =>
  Schema.decodeUnknownSync(
    Schema.toCodecJson(Schema.make<Schema.Codec<unknown, unknown>>(schema.ast)),
  );
const at = "2026-06-03T13:42:00.000Z";
const info = {
  label: "This server",
  platform: { os: "linux", arch: "x64" },
  serverVersion: "1.0.0",
  capabilities: { repositoryIdentity: false },
};
const thread = {
  createdBy: "user",
  creationSource: "web",
  id: "thread-7",
  projectId: "project-4",
  title: "Work",
  providerInstanceId: "codex",
  modelSelection: { instanceId: "codex", model: "gpt-test" },
  runtimeMode: "full-access",
  interactionMode: "default",
  branch: null,
  worktreePath: null,
  activeProviderThreadId: null,
  lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: "thread-7" },
  forkedFrom: null,
  createdAt: at,
  updatedAt: at,
  archivedAt: null,
  deletedAt: null,
  workflowRun: { runId: "flow-9", workflow: "check", step: "verify" },
  delegatedFrom: { threadId: "thread-parent", title: "Parent" },
  linkOrigin: { sessionId: "credential-3", label: "Agent", access: "read-only" },
};
const task = {
  id: "task-1",
  threadId: "thread-7",
  runId: "run-1",
  parentNodeId: "node-parent",
  origin: "app_owned",
  createdBy: "agent",
  driver: "codex",
  providerInstanceId: "codex",
  providerThreadId: null,
  childThreadId: "thread-local-child",
  nativeTaskRef: null,
  prompt: "",
  title: "Local child",
  model: null,
  status: "completed",
  result: "done",
  startedAt: null,
  completedAt: at,
  updatedAt: at,
  promptOmitted: true,
  resultOmitted: true,
};
const item = (id: string, type: string, extra: Record<string, unknown> = {}) => ({
  id,
  type,
  threadId: "thread-7",
  runId: null,
  nodeId: null,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal: 1,
  status: "completed",
  title: null,
  startedAt: null,
  completedAt: null,
  updatedAt: at,
  ...extra,
});
const known = item("item-keep", "system_notice", { message: "done" }),
  future = item("item-skip", "future_widget", { opaque: "data" });
const row = (position: number, value: ReturnType<typeof item>) => ({
  position,
  visibility: "local",
  sourceThreadId: "thread-7",
  sourceItemId: value.id,
  item: value,
});
const projection = {
  thread,
  runs: [],
  attempts: [],
  nodes: [],
  subagents: [task],
  providerSessions: [],
  providerThreads: [],
  providerTurns: [],
  runtimeRequests: [],
  messages: [],
  plans: [],
  turnItems: [future, known],
  checkpointScopes: [],
  checkpoints: [],
  contextHandoffs: [],
  contextTransfers: [],
  visibleTurnItems: [row(0, future), row(1, known)],
  updatedAt: at,
};

test("server metadata and lifecycle reject targeting identities", () => {
  TestAssert.deepStrictEqual(decode(S.ServerInfo)(info), info);
  TestAssert.throws(() => decode(S.ServerInfo)({ ...info, environmentId: "retired-server" }));
  expect(
    decode(S.ServerLifecycleStreamEvent)({
      version: 1,
      type: "ready",
      sequence: 5,
      payload: { at, environment: info },
    }),
  ).toMatchObject({ payload: { environment: info } });
  expect(
    decode(S.ServerLifecycleStreamEvent)({
      version: 1,
      type: "welcome",
      sequence: 0,
      payload: { environment: info, cwd: "/workspace", projectName: "Folder" },
    }),
  ).toMatchObject({ payload: { environment: info } });
  TestAssert.deepStrictEqual(decode(S.ServerConfig.fields.environment)(info), info);
  TestAssert.ok(!("directEndpoints" in S.ServerConfig.fields));
});

test("MCP rejects obsolete nested, JSON and top-level targets without losing bounds", () => {
  expect(
    decode(M.OrchestratorMcpDelegateTaskInput)({
      task: "Inspect",
      target: { projectId: "project-4" },
    }).target,
  ).toStrictEqual({ projectId: "project-4" });
  for (const target of [
    { environmentId: "retired-server" },
    JSON.stringify({ environmentId: "retired-server" }),
  ])
    TestAssert.throws(() =>
      decode(M.OrchestratorMcpDelegateTaskInput)({ task: "Inspect", target }),
    );
  for (const [schema, input] of [
    [M.OrchestratorMcpThreadReadInput, { threadId: "thread-7" }],
    [M.OrchestratorMcpCapabilitiesInput, {}],
    [M.OrchestratorMcpScheduleTaskInput, { prompt: "Inspect" }],
  ] as const)
    TestAssert.throws(() => decodeUnknown(schema)({ ...input, environmentId: "retired-server" }));
  TestAssert.throws(() => decode(M.OrchestratorMcpCreateThreadsInput)({ threads: [] }));
  TestAssert.throws(() => decode(M.OrchestratorMcpDelegateTaskInput)({ task: "x".repeat(120001) }));
});

test("projection, bounded snapshot, history and events preserve local DTOs transitively", () => {
  TestAssert.throws(() => decode(NativeO.OrchestrationV2ThreadProjection)(projection));
  const nativeProjection = {
    ...projection,
    thread: {
      ...thread,
      workflowRun: { ...thread.workflowRun, environmentId: "legacy-server" },
      delegatedFrom: { ...thread.delegatedFrom, environmentId: "legacy-server" },
    },
  };
  TestAssert.strictEqual(
    decode(NativeO.OrchestrationV2ThreadProjection)(nativeProjection).thread.workflowRun
      ?.environmentId,
    "legacy-server",
  );
  const decoded = decode(O.OrchestrationV2ThreadProjection)(projection);
  TestAssert.strictEqual(decoded.thread.workflowRun?.runId, "flow-9");
  TestAssert.deepStrictEqual(decoded.thread.delegatedFrom, {
    threadId: "thread-parent",
    title: "Parent",
  });
  TestAssert.strictEqual(decoded.thread.linkOrigin?.sessionId, "credential-3");
  TestAssert.deepStrictEqual(
    decoded.turnItems.map((item) => item.id),
    ["item-keep"],
  );
  TestAssert.deepStrictEqual(
    decoded.visibleTurnItems.map((row) => row.item.id),
    ["item-keep"],
  );
  expect(decoded.subagents[0]).toMatchObject({ promptOmitted: true, resultOmitted: true });
  const encoded = encode(O.OrchestrationV2ThreadBoundedSnapshot)({
    snapshotSequence: 5,
    projection: decoded,
    historyCursor: "opaque-4",
    hasMoreHistory: true,
    latestLocalTurnOrdinal: 2,
    idTable: true,
    turnItemsOmitLocalVisible: true,
  });
  expect(encoded).toMatchObject({ ids: expect.any(Array) });
  const bounded = decode(O.OrchestrationV2ThreadBoundedSnapshot)(encoded);
  TestAssert.strictEqual(bounded.projection.thread.id, "thread-7");
  TestAssert.strictEqual(bounded.projection.subagents[0]?.id, "task-1");
  TestAssert.strictEqual(bounded.historyCursor, "opaque-4");
  TestAssert.strictEqual(bounded.turnItemsOmitLocalVisible, true);
  const history = decode(O.OrchestrationV2ThreadHistoryPage)({
    snapshotSequence: 8,
    items: [row(0, future), row(1, known)],
    nextCursor: "opaque-3",
    hasMoreHistory: true,
    subagents: [task],
  });
  TestAssert.deepStrictEqual(
    history.items.map((row) => row.item.id),
    ["item-keep"],
  );
  TestAssert.strictEqual(history.subagents?.[0]?.childThreadId, "thread-local-child");
  TestAssert.strictEqual(
    decode(O.OrchestrationV2AppThreadJson)(thread).workflowRun?.step,
    "verify",
  );
  const event = {
    kind: "event",
    sequence: 6,
    event: {
      id: "event-3",
      threadId: "thread-7",
      occurredAt: at,
      type: "thread.created",
      payload: thread,
    },
  };
  expect(decode(O.OrchestrationV2ThreadStreamItem)(event)).toMatchObject({
    kind: "event",
    event: { type: "thread.created", payload: { workflowRun: { workflow: "check" } } },
  });
  TestAssert.deepStrictEqual(
    decode(O.OrchestrationV2ThreadStreamItem)({
      ...event,
      event: { ...event.event, type: "future.event", payload: {} },
    }),
    { kind: "unknown-event", sequence: 6, eventType: "future.event" },
  );
  TestAssert.throws(() =>
    decode(O.OrchestrationV2ThreadStreamItem)({ ...event, event: { ...event.event, payload: {} } }),
  );
  TestAssert.throws(() =>
    decode(O.OrchestrationV2ThreadBoundedSnapshot)({
      snapshotSequence: 5,
      projection,
      historyCursor: null,
      hasMoreHistory: false,
      latestLocalTurnOrdinal: -1,
    }),
  );
});

test("shells, launch and workflow preserve local provenance and real credential fencing", () => {
  const shell = {
    ...thread,
    latestRunId: null,
    activeRunId: null,
    status: "idle",
    pendingRuntimeRequest: null,
    latestVisibleMessage: null,
    latestUserMessageAt: null,
    hasActionableProposedPlan: false,
    itemCount: 0,
    visibleItemCount: 0,
    settledOverride: null,
    settledAt: null,
  };
  for (const [schema, input] of [
    [O.OrchestrationV2ThreadFamily, { snapshotSequence: 3, threads: [shell] }],
    [
      O.OrchestrationV2ArchivedShellSnapshot,
      { schemaVersion: 2, snapshotSequence: 3, projects: [], threads: [shell] },
    ],
    [
      O.OrchestrationV2ShellSnapshot,
      {
        schemaVersion: 2,
        snapshotSequence: 3,
        projects: [],
        threads: [shell],
        archivedThreads: [],
      },
    ],
  ] as const)
    expect(decodeUnknown(schema)(input)).toMatchObject({
      threads: [{ workflowRun: { runId: "flow-9" } }],
    });
  TestAssert.strictEqual(
    decode(O.OrchestrationV2ThreadLaunchResult)({
      threadId: "thread-7",
      projection,
      resumed: false,
    }).projection.thread.delegatedFrom?.threadId,
    "thread-parent",
  );
  const question = {
    runId: "flow-9",
    name: "confirm",
    request: { title: "Continue?" },
    askedAt: at,
    thread: { threadId: "thread-7" },
  };
  TestAssert.deepStrictEqual(decode(W.WorkflowQuestion)(question).thread, { threadId: "thread-7" });
  TestAssert.throws(() =>
    decode(W.WorkflowQuestion)({
      ...question,
      thread: { threadId: "thread-7", environmentId: "retired-server" },
    }),
  );
  TestAssert.strictEqual(
    O.linkOriginIsFenced({ sessionId: "credential-3", label: "Agent", access: "read-only" }),
    true,
  );
  TestAssert.strictEqual(
    O.linkOriginIsFenced({ sessionId: "credential-3", label: "Agent", access: "full-access" }),
    false,
  );
});

test("preview hosts are ID-free without weakening diagnostic credential failures", () => {
  TestAssert.deepStrictEqual(
    decode(P.PreviewAutomationHost)({
      clientId: "browser",
      supportedOperations: ["status", "resize"],
    }),
    { clientId: "browser", supportedOperations: ["status", "resize"] },
  );
  TestAssert.throws(() =>
    decode(P.PreviewAutomationHost)({ clientId: "browser", environmentId: "retired-server" }),
  );
  const error = new P.McpCapabilityUnavailableError({
    capability: "preview",
    threadId: ThreadId.make("thread-7"),
  });
  TestAssert.strictEqual(error._tag, "McpCapabilityUnavailableError");
  TestAssert.match(error.message, /does not grant/);
  TestAssert.deepStrictEqual(encode(P.McpCapabilityUnavailableError)(error), {
    _tag: "McpCapabilityUnavailableError",
    capability: "preview",
    threadId: "thread-7",
  });
  const denied = new P.PreviewAutomationUnavailableError({
    capability: "preview",
    threadId: ThreadId.make("thread-7"),
  });
  TestAssert.match(denied.message, /Do not retry/);
});

test("guest attribution remains ID-free server provenance, not a targeting shortcut", () => {
  const attribution = {
    shareId: "share-2",
    guestMessageId: "guest-4",
    name: "Visitor",
    text: "Guest words",
  };
  expect(
    decode(O.OrchestrationV2ConversationMessage.fields.context)({
      version: 1,
      records: [],
      guest: attribution,
    }),
  ).toMatchObject({ guest: attribution });
  TestAssert.throws(() =>
    decode(O.OrchestrationV2ConversationMessage.fields.context)({
      version: 1,
      records: [],
      guest: { ...attribution, environmentId: "foreign" },
    }),
  );
});

test("voice keeps real provider choices but rejects machine targets", () => {
  TestAssert.deepStrictEqual(decode(Settings.VoiceTranscriptionDestination)({ kind: "server" }), {
    kind: "server",
  });
  TestAssert.deepStrictEqual(
    decode(Settings.VoiceTranscriptionDestination)({ kind: "cloud", provider: "openai" }),
    { kind: "cloud", provider: "openai" },
  );
  for (const input of [
    { kind: "environment", environmentId: "retired-server" },
    { kind: "server", environmentId: "retired-server" },
    { kind: "cloud", provider: "xai", environmentId: "retired-server" },
  ])
    TestAssert.throws(() => decode(Settings.VoiceTranscriptionDestination)(input));
  TestAssert.strictEqual(
    decode(Settings.ClientSettingsSchema)({}).environmentIdentificationMode,
    "artwork",
  );
});

test("desktop update and managed device methods are absent from product RPC, not faked as unsupported services", () => {
  for (const method of [
    "server.commitDesktopUpdate",
    "device.configure",
    "device.list",
    "device.testHost",
    "device.easAccount",
    "device.simlockIdentity",
    "device.open",
    "device.close",
    "device.shutdown",
    "device.detail",
    "device.action",
    "subscribeDeviceState",
  ]) {
    expect(R.WsRpcGroup.requests.has(method)).toBe(false);
    expect(NativeRpc.WsRpcGroup.requests.has(method)).toBe(true);
  }
  for (const method of [
    "provider.auth.start",
    "projects.readFile",
    "terminal.open",
    "terminal.write",
    "preview.open",
    "preview.clearProfile",
    "preview.reportStatus",
  ])
    expect(R.WsRpcGroup.requests.has(method)).toBe(true);
});

test("retired host settings fail product decoding while native defaults and supported settings remain", () => {
  const update = R.WsRpcGroup.requests.get(R.WS_METHODS.serverUpdateSettings);
  TestAssert.ok(update);
  for (const patch of [
    { enableDeviceSupport: true },
    { enableAgentDeviceAccess: false },
    { deviceOnboardingCompleted: true },
    { deviceHosts: [] },
    { easDeviceHosts: [] },
    { simlockDeviceHosts: [] },
    { simlockDeviceHostsEnabled: false },
    { projectSettingsOverrides: { "project-4": { enableAgentDeviceAccess: true } } },
  ]) {
    TestAssert.throws(() => decodeUnknown(update.payloadSchema)({ patch }));
    expect(decode(NativeSettings.ClientServerSettingsPatch)(patch)).toEqual(patch);
  }
  const patch = {
    enableAgentBrowserAccess: false,
    projectSettingsOverrides: { "project-4": { enableAgentBrowserAccess: true } },
  };
  expect(decodeUnknown(update.payloadSchema)({ patch })).toEqual({ patch });
  const defaults = decode(NativeSettings.ServerSettings)({});
  expect(defaults.enableDeviceSupport).toBe(false);
  expect(defaults.enableAgentDeviceAccess).toBe(false);
  expect(defaults.simlockDeviceHosts).toEqual([]);
});

test("actual RPC/HTTP codecs remain local while provider login remains available", () => {
  TestAssert.strictEqual(R.WsRpcGroup.requests.has(R.WS_METHODS.chatGptHandoffSubscribe), false);
  TestAssert.strictEqual(R.WsRpcGroup.requests.has(R.WS_METHODS.providerAuthStart), true);
  TestAssert.strictEqual(R.WsRpcGroup.requests.has(R.WS_METHODS.chatGptReconnectProfile), true);
  TestAssert.strictEqual(R.WsRpcGroup.requests.has(R.WS_METHODS.peerLinksList), false);
  const rpc = R.WsRpcGroup.requests.get("orchestration.getThreadProjection");
  TestAssert.ok(rpc && rpc._tag === "orchestration.getThreadProjection");
  expect(decodeUnknown(rpc.successSchema)(projection)).toMatchObject({
    thread: { workflowRun: { runId: "flow-9" } },
  });
  const http = H.PaperkiteEnvironmentHttpApi;
  TestAssert.deepStrictEqual(Object.keys(http.groups).sort(), [
    "metadata",
    "orchestration",
    "projects",
    "pullRequests",
    "voice",
    "webhooks",
  ]);
  const descriptorSchema = [...http.groups.metadata.endpoints.descriptor.success][0];
  const snapshotSchema = [...http.groups.orchestration.endpoints.threadSnapshot.success][0];
  TestAssert.ok(descriptorSchema && snapshotSchema);
  TestAssert.deepStrictEqual(decodeUnknown(descriptorSchema)(info), info);
  expect(decodeUnknown(snapshotSchema)({ snapshotSequence: 5, projection })).toMatchObject({
    projection: { thread: { delegatedFrom: { threadId: "thread-parent" } } },
  });
});

test("visit events retain both legacy and separately scored opens on the single server", () => {
  expect(NativeO.isKnownOrchestrationV2EventType("thread.visit-recorded")).toBe(true);
  expect(O.isKnownOrchestrationV2EventType("thread.visit-recorded")).toBe(true);
  for (const opens of [
    { openedAt: 100, score: 1, picks: [] },
    { openedAt: 200, scoredAt: 100, score: 1, picks: [] },
  ]) {
    const visit = { lastVisitedAt: null, opens };
    const native = decode(NativeO.OrchestrationV2ThreadVisitJson)(visit);
    const single = decode(O.OrchestrationV2ThreadVisitJson)(native);
    expect(single).toEqual(visit);
    expect(encode(O.OrchestrationV2ThreadVisitJson)(single)).toEqual(visit);
  }
});
