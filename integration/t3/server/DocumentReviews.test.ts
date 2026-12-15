import { MessageId, ProjectId, ThreadId, ScheduledTaskId } from "@t3tools/contracts";
import { McpSchema, McpServer } from "effect/ai";
import * as Schema from "effect/Schema";
import * as McpHttpServer from "../../mcp/McpHttpServer.ts";
import { McpInvocationContext, type McpInvocationScope } from "../../mcp/McpInvocationContext.ts";
import { idleThreadProjection, liveThreadShell } from "../../mcp/McpToolAccess.testkit.ts";
import { ThreadManagementService } from "../../orchestration-v2/ThreadManagementService.ts";
import * as Tools from "./DocumentChatTools.ts";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { makeStore } from "@paperkite/core/DocumentStore";
import { withDocumentProposal } from "@paperkite/core/Documents";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import * as SqlitePersistence from "../../persistence/ProductSqlite.ts";
import { saveApplication } from "./Applications.ts";
import { acceptedContext, prepareContext } from "./ChatContext.ts";
import * as Reviews from "./DocumentReviews.ts";
import * as Documents from "./Documents.ts";

const applicationId = "11111111-2222-4333-8444-555555555555";
const target = { applicationId, threadId: "first" };
const original = {
  templateId: applicationId,
  revision: 0,
  fields: [
    { key: "experience", label: "Experience", entries: ["Hidden", "Visible"], hidden: [0] },
    { key: "phone", label: "Phone", entries: ["Private"] },
    { key: "signature", label: "Signature", entries: [""], signature: "Private" },
  ],
};
const edit = { key: "experience", index: 0, text: "New entry" };
const chat = { ...target, action: "chatContext", mode: "read" } as const;
const services = Layer.merge(
  Reviews.layer,
  Documents.layerWithRenderer(() => Effect.succeed("")),
).pipe(Layer.provideMerge(SqlitePersistence.layerMemory), Layer.provide(NodeServices.layer));
const setup = Effect.gen(function* () {
  const store = yield* makeStore;
  const reviews = yield* Reviews.DocumentReviews;
  yield* saveApplication({
    id: applicationId,
    company: "Studio",
    position: "Engineer",
    revision: 0,
    contact: "",
    deadline: "",
    posting: "Job description",
    notes: "",
    status: "draft",
  });
  yield* store.putImport({
    baseId: null,
    id: applicationId,
    kind: "cv",
    format: "tex",
    data: "",
    main: null,
    revision: 0,
    draft: { name: "Layout", mappings: [], reviewing: true, profile: { revision: 0, fields: [] } },
  });
  yield* store.changeImport({ id: applicationId, revision: 1 }, { proof: "fixture" });
  yield* store.approve({ id: applicationId, revision: 2 });
  yield* store.save(applicationId, "cv", original);
  return { store, reviews };
});
const deliver = Effect.gen(function* () {
  const delivery = yield* prepareContext(target, true);
  if (!delivery) throw Error("missing delivery");
  yield* acceptedContext(delivery);
});
it.effect(
  "uses a single shared review inbox for web and agent, without changing saved documents",
  () =>
    Effect.gen(function* () {
      const { store, reviews } = yield* setup;
      const web = yield* Documents.Documents;
      expect(yield* Effect.flip(reviews.read(target, "cv"))).toBe("invalid");
      yield* deliver;
      expect((yield* reviews.application(target)).posting).toBe("Job description");
      expect(yield* Effect.flip(reviews.application({ ...target, threadId: "other" }))).toBe(
        "invalid",
      );
      expect(yield* Effect.flip(reviews.read({ ...target, applicationId: "another" }, "cv"))).toBe(
        "invalid",
      );
      const saved = yield* reviews.read(target, "cv");
      expect(saved.source).toBe("saved");
      expect(saved.fields).toEqual([
        { key: "experience", label: "Experience", entries: ["Visible"] },
      ]);
      expect(yield* Effect.flip(reviews.propose(target, "cv", saved.token, [edit, edit]))).toBe(
        "invalid",
      );
      expect(
        yield* Effect.flip(
          reviews.propose(target, "cv", saved.token, [{ ...edit, key: "signature" }]),
        ),
      ).toBe("invalid");
      yield* reviews.propose(target, "cv", saved.token, [edit]);
      expect(yield* Effect.flip(reviews.propose(target, "cv", saved.token, [edit]))).toBe(
        "conflict",
      );
      const response = yield* web.execute(chat);
      if (response.type !== "chatContext" || !response.reviews?.[0]?.proposal)
        throw Error("missing suggestion");
      const proposal = response.reviews[0].proposal;
      const draft = { ...original, revision: 1 };
      expect(withDocumentProposal(draft, proposal)?.fields[0]?.entries).toEqual([
        "Hidden",
        "New entry",
      ]);
      expect(
        withDocumentProposal(
          { ...draft, fields: [{ key: "experience", label: "Experience", entries: ["Newer"] }] },
          proposal,
        ),
      ).toBeNull();
      const accept = {
        ...target,
        action: "reviewProposal",
        id: proposal.id,
        kind: "cv",
        accept: true,
      } as const;
      expect(yield* web.execute(accept)).toEqual({ type: "saved" });
      expect(yield* web.execute(accept)).toEqual({ type: "error", reason: "conflict" });
      expect(yield* store.snapshot(applicationId, "cv")).toEqual(draft);
      expect((yield* store.readProfile()).fields).toEqual([]);
    }).pipe(Effect.provide(services)),
);
it.effect(
  "limits explicit drafts to one chat, invalidates on off, expiry and concurrent saves",
  () =>
    Effect.gen(function* () {
      const { reviews, store } = yield* setup;
      const share = {
        ...target,
        action: "shareDraft",
        kind: "cv",
        document: {
          ...original,
          revision: 1,
          fields: [
            { key: "experience", label: "Roles", entries: ["Draft"] },
            ...original.fields.slice(1),
          ],
        },
      } as const;
      yield* reviews.handle(share);
      yield* deliver;
      const draft = yield* reviews.read(target, "cv");
      expect(draft.source).toBe("draft");
      expect(draft.fields).toEqual([{ key: "experience", label: "Roles", entries: ["Draft"] }]);
      const other = { ...target, threadId: "another" };
      yield* acceptedContext((yield* prepareContext(other, true))!);
      expect((yield* reviews.read(other, "cv")).source).toBe("saved");
      expect(yield* Effect.flip(reviews.propose(other, "cv", draft.token, [edit]))).toBe(
        "conflict",
      );
      yield* reviews.handle({ ...chat, mode: "off" });
      expect(yield* Effect.flip(reviews.read(target, "cv"))).toBe("invalid");
      expect(yield* Effect.flip(reviews.handle(share))).toBe("invalid");
      yield* reviews.handle({ ...chat, mode: "next" });
      yield* deliver;
      expect(yield* Effect.flip(reviews.propose(target, "cv", draft.token, [edit]))).toBe(
        "conflict",
      );
      yield* reviews.handle(share);
      yield* TestClock.adjust("31 minutes");
      const saved = yield* reviews.read(target, "cv");
      expect(saved.source).toBe("saved");
      yield* reviews.propose(target, "cv", saved.token, [edit]);
      const result = yield* reviews.handle(chat);
      if (result.type !== "chatContext" || !result.reviews[0]?.proposal)
        throw Error("missing suggestion");
      const decision = {
        ...target,
        action: "reviewProposal",
        kind: "cv",
        id: result.reviews[0].proposal.id,
        accept: true,
      } as const;
      yield* store.save(applicationId, "cv", { ...original, revision: 1 });
      expect(yield* Effect.flip(reviews.handle(decision))).toBe("conflict");
      yield* reviews.handle({ ...decision, accept: false });
      expect(yield* Effect.flip(reviews.read(target, "cv"))).toBe("conflict");
    }).pipe(Effect.provide(services)),
);

const decodeToken = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ token: Schema.String })),
);
const clientInfo = { name: "paperkite-test", version: "1" };
const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientCapabilities: {},
  clientInfo,
  initializePayload: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo },
  getClient: Effect.die("unused"),
});
const id = ThreadId.make(target.threadId);
const shell = { ...liveThreadShell(id), projectId: ProjectId.make("application-" + applicationId) };
const scope: McpInvocationScope = {
  requestNamespace: "thread:first",
  client: undefined,
  capabilities: new Set(["orchestration"]),
  issuedAt: 1,
  thread: { threadId: id, providerInstanceId: shell.providerInstanceId, providerSessionId: "test" },
};
const runId = shell.activeRunId!;
const messageId = MessageId.make("user");
const projection = {
  ...idleThreadProjection(shell),
  runs: [
    {
      id: runId,
      threadId: id,
      ordinal: 1,
      providerInstanceId: shell.providerInstanceId!,
      modelSelection: shell.modelSelection,
      providerThreadId: null,
      userMessageId: messageId,
      rootNodeId: null,
      activeAttemptId: null,
      status: "running" as const,
      requestedAt: shell.createdAt,
      startedAt: shell.createdAt,
      completedAt: null,
      checkpointId: null,
      contextHandoffId: null,
    },
  ],
  messages: [
    {
      id: messageId,
      threadId: id,
      runId,
      nodeId: null,
      role: "user" as const,
      text: "Please edit my CV",
      attachments: [],
      streaming: false,
      createdAt: shell.createdAt,
      updatedAt: shell.createdAt,
      createdBy: "user" as const,
      creationSource: "web" as const,
    },
  ],
};
const call = (name: string, args: Record<string, unknown>, invocation = scope) =>
  McpServer.McpServer.pipe(
    Effect.flatMap((server) => server.callTool({ name, arguments: args })),
    Effect.map(({ content }) =>
      content.map((part) => (part.type === "text" ? part.text : "")).join(""),
    ),
    Effect.provideService(McpInvocationContext, invocation),
    Effect.provideService(McpSchema.McpServerClient, client),
  );
it.effect(
  "routes actual MCP calls to the current web chat only and blocks outside, child and scheduled callers",
  () => {
    let scheduled = false;
    const threads = Layer.mock(ThreadManagementService)({
      getThreadShell: () => Effect.succeed(shell),
      getThreadRecords: () =>
        Effect.succeed(
          scheduled
            ? {
                ...projection,
                messages: projection.messages.map((m) => ({
                  ...m,
                  scheduledTaskId: ScheduledTaskId.make("scheduled"),
                })),
              }
            : projection,
        ),
    });
    const server = McpHttpServer.toolkitRegistration(Tools.toolkit, Tools.layer).pipe(
      Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
      Layer.provideMerge(threads),
      Layer.provideMerge(services),
    );
    return Effect.gen(function* () {
      const { reviews } = yield* setup;
      yield* deliver;
      const job = yield* call("paperkite_get_application", {});
      expect(job).toContain("Job description");
      const data = yield* call("paperkite_read_document", { kind: "cv" });
      expect(data).toContain("Visible");
      expect(data).not.toContain("Hidden");
      const { token } = yield* decodeToken(data);
      expect(
        yield* call("paperkite_propose_document", { kind: "cv", token, changes: [edit] }),
      ).toContain("pending");
      expect(yield* reviews.handle(chat)).toMatchObject({
        reviews: [{ kind: "cv", proposal: { changes: [{ text: "New entry" }] } }],
      });
      const clientScope = {
        ...scope,
        thread: undefined,
        client: { access: "full-access" as const, sessionId: "outside", label: "External" },
      };
      const outside = yield* call("paperkite_get_application", {}, clientScope).pipe(
        Effect.orElseSucceed(() => "hidden"),
      );
      expect(outside).not.toContain("Job description");
      expect(
        yield* call(
          "paperkite_get_application",
          {},
          { ...scope, thread: { ...scope.thread!, subagent: true } },
        ),
      ).toContain("capability_denied");
      scheduled = true;
      expect(yield* call("paperkite_get_application", {})).toContain("capability_denied");
      scheduled = false;
      yield* reviews.handle({ ...chat, mode: "off" });
      expect(yield* call("paperkite_get_application", {})).toContain("capability_denied");
    }).pipe(Effect.provide(server));
  },
);

it.effect(
  "shares an unsaved cover letter without a signature and revokes even an issued read token",
  () =>
    Effect.gen(function* () {
      const { reviews, store } = yield* setup;
      yield* deliver;
      const field = { key: "text:Letter", label: "Letter", entries: ["Opening"] };
      const draft = { ...original, fields: [field, ...original.fields.slice(1)] };
      const cover = { ...target, kind: "cover" as const };
      const share = { ...cover, action: "shareDraft" as const, document: draft };
      yield* reviews.handle(share);
      const read = yield* reviews.read(target, "cover");
      expect(read.fields).toEqual([field]);
      yield* reviews.handle({ ...cover, action: "withdrawDraft" });
      yield* reviews.handle(share);
      const replacement = { ...edit, key: field.key };
      expect(yield* Effect.flip(reviews.propose(target, "cover", read.token, [replacement]))).toBe(
        "conflict",
      );
      const fresh = yield* reviews.read(target, "cover");
      yield* reviews.propose(target, "cover", fresh.token, [replacement]);
      const inbox = yield* reviews.handle(chat);
      if (inbox.type !== "chatContext" || !inbox.reviews[0]?.proposal)
        throw Error("missing suggestion");
      const applied = withDocumentProposal(draft, inbox.reviews[0].proposal);
      expect(applied?.fields[0]?.entries).toEqual([replacement.text]);
      expect(applied?.fields.slice(1)).toEqual(original.fields.slice(1));
      expect(yield* store.snapshot(applicationId, "cover")).toBeNull();
    }).pipe(Effect.provide(services)),
);
