import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import { MessageId, RunId, ThreadId, type OrchestrationV2Run } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { idleThreadProjection, liveThreadShell } from "../mcp/McpToolAccess.testkit.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as WorkflowAgentThreads from "./WorkflowAgentThreads.ts";
import { WorkflowAgents } from "./WorkflowAgents.ts";
import { unavailable, WorkflowForge } from "./WorkflowForge.ts";

const shell = liveThreadShell(ThreadId.make("thread:workflow-local"));
const run = {
  id: RunId.make("run:workflow-local"),
  threadId: shell.id,
  ordinal: 1,
  providerInstanceId: shell.providerInstanceId,
  modelSelection: shell.modelSelection,
  providerThreadId: null,
  userMessageId: MessageId.make("message:workflow-local"),
  rootNodeId: null,
  activeAttemptId: null,
  status: "completed",
  requestedAt: shell.createdAt,
  startedAt: shell.createdAt,
  completedAt: shell.updatedAt,
  checkpointId: null,
  contextHandoffId: null,
  output: { value: { answer: "Local result" }, submittedAt: "2026-01-01T00:00:00.000Z" },
} satisfies OrchestrationV2Run;
const startInput = {
  key: "workflow:run:step",
  origin: { runId: "workflow-run", workflow: "local-test", step: "review" },
  title: "Review",
  prompt: "Review local files.",
  outputSchema: undefined,
  model: shell.modelSelection,
  project: shell.projectId,
  thread: undefined,
};

const harness = () => {
  const launched: Array<ThreadLaunch.ThreadLaunchInput> = [];
  const interrupted: Array<ThreadManagement.ThreadManagementInterruptInput> = [];
  const reads: Array<ThreadId> = [];
  const layer = WorkflowAgentThreads.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        NodeCrypto.layer,
        ServerSettings.layerTest(),
        Layer.mock(ProviderRegistry.ProviderRegistry)({}),
        Layer.succeed(WorkflowForge, unavailable),
        Layer.mock(ProjectService.ProjectService)({
          getById: () =>
            Effect.succeedSome({
              id: shell.projectId,
              title: "Local project",
              workspaceRoot: "/projects/local",
              repositoryIdentity: null,
              faviconPath: null,
              defaultModelSelection: shell.modelSelection,
              defaultThreadEnvMode: null,
              scripts: [],
              trackedFolders: [],
              pinnedAt: null,
              archivedAt: null,
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
              deletedAt: null,
            }),
        }),
        Layer.mock(ThreadLaunch.ThreadLaunchService)({
          launch: (input) =>
            Effect.sync(() => {
              launched.push(input);
              const threadId = input.threadId ?? shell.id;
              return {
                threadId,
                projection: {
                  ...idleThreadProjection(liveThreadShell(threadId)),
                  runs: [
                    {
                      ...run,
                      threadId,
                      userMessageId: input.initialMessage?.messageId ?? run.userMessageId,
                    },
                  ],
                },
                resumed: false,
              };
            }),
        }),
        Layer.mock(ThreadManagement.ThreadManagementService)({
          getThreadShell: (threadId) =>
            Effect.sync(() => {
              reads.push(threadId);
              return shell;
            }),
          waitForThread: () => Effect.succeed({ threadId: shell.id, run, timedOut: false }),
          getThreadRecords: () => Effect.succeed(idleThreadProjection(shell)),
          interruptThread: (input) =>
            Effect.sync(() => {
              interrupted.push(input);
              return { type: "no_active_run" as const };
            }),
        }),
      ),
    ),
  );
  return { launched, interrupted, reads, layer };
};

it.effect(
  "keeps local workflow launches deterministic and local result and stop operations usable",
  () => {
    const state = harness();
    return Effect.gen(function* () {
      const agents = yield* WorkflowAgents;
      const first = yield* agents.start(startInput);
      const retry = yield* agents.start(startInput);
      expect(retry).toEqual(first);
      expect(state.launched).toHaveLength(2);
      expect(state.launched[0]).toMatchObject({
        projectId: shell.projectId,
        modelSelection: shell.modelSelection,
        workspaceStrategy: { type: "root" },
        workflowRun: startInput.origin,
      });
      expect(state.launched[0]?.workflowRun).not.toHaveProperty("environmentId");
      expect(first).not.toHaveProperty("environmentId");
      expect(state.launched[1]?.commandId).toBe(state.launched[0]?.commandId);
      const result = yield* agents.result({
        threadId: shell.id,
        turnId: run.id,
      });
      expect(result).toMatchObject({ ending: "completed", output: { answer: "Local result" } });
      expect(yield* agents.interrupt({ threadId: shell.id, turnId: run.id })).toBe("ended");
      expect(state.interrupted).toHaveLength(1);
      expect(state.interrupted[0]).toMatchObject({ threadId: shell.id, runId: run.id });
    }).pipe(Effect.provide(state.layer));
  },
);
