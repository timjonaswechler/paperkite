import { assert } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { CommandId, EventId, type ProjectId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import * as EventSink from "../EventSink.ts";

export const registerReplayProject = Effect.fn("ReplayProject.register")(function* (
  projectId: ProjectId,
  workspaceRoot: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  assert.isFalse(yield* fs.exists(path.join(workspaceRoot, ".git")));
  const sink = yield* EventSink.EventSinkV2;
  const now = yield* DateTime.now;
  const occurredAt = DateTime.formatIso(now);
  const commandId = CommandId.make(`register:${projectId}`);
  yield* sink.commitProjectCommand({
    commandId,
    projectId,
    commandType: "project.create",
    acceptedAt: now,
    event: {
      eventId: EventId.make(`registered:${projectId}`),
      aggregateKind: "project",
      aggregateId: projectId,
      occurredAt,
      commandId,
      causationEventId: null,
      correlationId: commandId,
      metadata: {},
      type: "project.created",
      payload: {
        projectId,
        title: "Replay project",
        workspaceRoot,
        defaultModelSelection: null,
        scripts: [],
        createdAt: occurredAt,
        updatedAt: occurredAt,
      },
    },
  });
}, Effect.provide(NodeServices.layer));
