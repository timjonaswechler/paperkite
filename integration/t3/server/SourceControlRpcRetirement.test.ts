import { expect, it } from "@effect/vitest";
import {
  IssueCommentInput,
  IssueCreateInput,
  GitPreparePullRequestThreadInput,
  GitRunStackedActionInput,
  PaperkiteRpcClientSignals,
  PullRequestActionInput,
  PullRequestListInput,
  PullRequestRef,
  VcsRemoveWorktreeInput,
  RpcFeatureAvailability,
  WsRpcGroup as NativeWsRpcGroup,
  WorkspaceAddTaskFolderRepositoryInput,
} from "@t3tools/contracts";
import { WS_METHODS, WsRpcGroup } from "@t3tools/contracts/single-server";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import type * as Rpc from "effect/rpc/Rpc";
import type * as RpcGroup from "effect/rpc/RpcGroup";
import type * as RpcMessage from "effect/rpc/RpcMessage";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as RpcServer from "effect/rpc/RpcServer";

const retiredResourceKeys = new Set([
  "t3/pullRequest/PullRequestReviewGuideService",
  "t3/vcs/GitVcsDriver",
  "t3/issue/IssueService",
  "t3/issue/IssueTrackerRegistry",
  "t3/workspace/TaskFolders",
  "t3/git/GitManager",
  "t3/git/GitWorkflowService",
  "t3/pullRequest/PullRequestService",
]);

it.effect("refuses retired source-control RPCs before handlers or resource acquisition", () =>
  Effect.gen(function* () {
    const resourceLookups: string[] = [];
    class ObservedServices extends Map<string, unknown> {
      override get(key: string) {
        if (retiredResourceKeys.has(key)) {
          resourceLookups.push(key);
          throw new Error(`Retired resource acquisition: ${key}`);
        }
        return super.get(key);
      }
    }
    let coreCalls = 0;
    let middlewareCalls = 0;
    const unexpectedCalls: string[] = [];
    const handlers = {
      ...(Object.fromEntries(
        Array.from(WsRpcGroup.requests.keys(), (tag) => [
          tag,
          () =>
            Effect.suspend(() => {
              unexpectedCalls.push(tag);
              return Effect.die(`Unexpected supported handler: ${tag}`);
            }),
        ]),
      ) as Record<RpcGroup.Rpcs<typeof WsRpcGroup>["_tag"], () => Effect.Effect<never>>),
      [WS_METHODS.serverReportClientActivity]: () =>
        Effect.sync(() => {
          coreCalls++;
        }),
    };
    const context = Context.merge(
      yield* Effect.context<never>(),
      yield* WsRpcGroup.toHandlers(handlers),
    ).pipe(
      Context.add(PaperkiteRpcClientSignals, (effect) => {
        middlewareCalls++;
        return effect;
      }),
      Context.add(RpcFeatureAvailability, (effect) => effect),
    );
    const responses = yield* Effect.acquireRelease(
      Queue.unbounded<RpcMessage.FromServerEncoded>(),
      Queue.shutdown,
    );
    const disconnects = yield* Effect.acquireRelease(Queue.unbounded<number>(), Queue.shutdown);
    const ready = yield* Deferred.make<Parameters<RpcServer.Protocol["Service"]["run"]>[0]>();
    const json = RpcSerialization.json.makeUnsafe();
    const protocol = yield* RpcServer.Protocol.make((writeRequest) =>
      Deferred.succeed(ready, writeRequest).pipe(
        Effect.as({
          disconnects,
          send: (_clientId: number, response: RpcMessage.FromServerEncoded) =>
            Queue.offer(responses, response).pipe(Effect.asVoid),
          end: () => Effect.void,
          clientIds: Effect.succeed(new Set([0])),
          initialMessage: Effect.succeedNone,
          supportsAck: false,
          supportsTransferables: false,
          supportsSpanPropagation: false,
          supportsNotifications: false,
          codecFor: RpcSerialization.json.codecFor,
        }),
      ),
    );
    const guarded = Context.makeUnsafe<
      | Rpc.ToHandler<RpcGroup.Rpcs<typeof WsRpcGroup>>
      | Rpc.Middleware<RpcGroup.Rpcs<typeof WsRpcGroup>>
      | RpcServer.Protocol
      | Scope.Scope
    >(new ObservedServices(Context.add(context, RpcServer.Protocol, protocol).mapUnsafe));
    yield* RpcServer.make(WsRpcGroup).pipe(
      Effect.updateContext((_live: Context.Context<Scope.Scope>) => guarded),
      Effect.forkScoped,
    );
    const write = yield* Deferred.await(ready);
    const roundTrip = Effect.fn("SourceControlRpcRetirement.roundTrip")(function* (
      id: string,
      tag: string,
      payload: unknown,
    ) {
      const encoded = json.encode({ _tag: "Request", id, tag, payload, headers: [] });
      expect(encoded).toBeTypeOf("string");
      const [request] = json.decode(encoded!);
      yield* write(0, request as RpcMessage.FromClientEncoded);
      return json.decode(json.encode(yield* Queue.take(responses))!)[0];
    });
    const payload = {
      projectId: "project:retired-review-guide",
      host: "github.com",
      repository: "fixture/project",
      number: 7,
    };
    const issueScope = {
      projectId: "project:retired-issue",
      tracker: "linear",
      host: "linear.app",
      scope: "ENG",
    };
    for (const [tag, schema, body] of [
      ["pullRequests.reviewGuide", PullRequestRef, payload],
      ["pullRequests.generateReviewGuide", PullRequestRef, payload],
      [
        "issues.create",
        IssueCreateInput,
        { ...issueScope, title: "Example", body: "", labels: [], assignees: [] },
      ],
      ["issues.comment", IssueCommentInput, { ...issueScope, key: "ENG-1", body: "Example" }],
      [
        "workspace.addTaskFolderRepository",
        WorkspaceAddTaskFolderRepositoryInput,
        { threadId: "thread:retired-task-folder", repositoryPath: "/fixture/project/api" },
      ],
      [
        "git.runStackedAction",
        GitRunStackedActionInput,
        { actionId: "retired-action", cwd: "/fixture/project", action: "commit_push_pr" },
      ],
      [
        "git.preparePullRequestThread",
        GitPreparePullRequestThreadInput,
        {
          cwd: "/fixture/project",
          reference: "https://github.com/fixture/project/pull/7",
          mode: "worktree",
        },
      ],
      [
        "vcs.createWorktree",
        NativeWsRpcGroup.requests.get("vcs.createWorktree")!.payloadSchema,
        { cwd: "/fixture/project", refName: "main", newRefName: "retired-branch", path: null },
      ],
      [
        "vcs.removeWorktree",
        VcsRemoveWorktreeInput,
        { cwd: "/fixture/project", path: "/fixture/worktree", force: true },
      ],
      ["pullRequests.list", PullRequestListInput, { state: "open" }],
      ["pullRequests.runAction", PullRequestActionInput, { ...payload, action: "merge" }],
    ] as const) {
      const nativeRequest = NativeWsRpcGroup.requests.get(tag);
      expect(nativeRequest?.payloadSchema).toBe(schema);
      expect(yield* Schema.decodeEffect(schema)(body)).toEqual(body);
      const response = yield* roundTrip(tag, tag, body);
      expect(resourceLookups).toEqual([]);
      expect(unexpectedCalls).toEqual([]);
      expect(coreCalls).toBe(0);
      expect(middlewareCalls).toBe(0);
      expect(response).toEqual({
        _tag: "Exit",
        requestId: tag,
        exit: {
          _tag: "Failure",
          cause: [{ _tag: "Die", defect: `Unknown request tag: ${tag}` }],
        },
      });
    }
    expect(
      yield* roundTrip("core", WS_METHODS.serverReportClientActivity, {
        clientId: "fixture-client",
        clientKind: "web",
        visible: true,
        focused: true,
        recentlyInteracted: true,
        scopes: [],
        observedAt: "2026-12-01T00:00:00.000Z",
      }),
    ).toEqual({ _tag: "Exit", requestId: "core", exit: { _tag: "Success", value: null } });
    expect(coreCalls).toBe(1);
    expect(middlewareCalls).toBe(1);
    expect(resourceLookups).toEqual([]);
    expect(unexpectedCalls).toEqual([]);
    for (const key of retiredResourceKeys) {
      expect(() => Context.getUnsafe(guarded, Context.Service<never, never>(key))).toThrow(
        `Retired resource acquisition: ${key}`,
      );
    }
    expect(resourceLookups).toEqual([...retiredResourceKeys]);
  }).pipe(Effect.scoped),
);
