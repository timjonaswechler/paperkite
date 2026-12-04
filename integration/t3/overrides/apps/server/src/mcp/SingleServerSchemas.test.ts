import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { advertisedJsonSchema } from "./advertisedJsonSchema.ts";
import { advertisedArgumentsOnly } from "./McpHttpServer.ts";
import { EnvironmentToolkit } from "./toolkits/environment/tools.ts";
import { OrchestratorToolkit } from "./toolkits/orchestrator/tools.ts";
import { ProjectToolkit } from "./toolkits/project/tools.ts";
import { ThreadToolkit } from "./toolkits/thread/tools.ts";

it("emits no server selectors in tool arguments, including nested delegate targets", () => {
  for (const toolkit of [EnvironmentToolkit, OrchestratorToolkit, ProjectToolkit, ThreadToolkit]) {
    for (const tool of Object.values(toolkit.tools)) {
      expect(JSON.stringify(advertisedJsonSchema(tool))).not.toContain('"environmentId"');
    }
  }
});

it.effect(
  "rejects obsolete delegate selectors instead of silently changing their destination",
  () =>
    Effect.gen(function* () {
      const decode = Schema.decodeUnknownEffect(
        advertisedArgumentsOnly(OrchestratorToolkit.tools.delegate_task),
      );
      const valid = { task: "Local task", target: { model: "test-model" } };
      expect(yield* decode(valid)).toEqual(valid);
      for (const [input, field] of [
        [{ ...valid, environmentId: "obsolete-server" }, "environmentId"],
        [
          { ...valid, target: { environmentId: "obsolete-server", model: "test-model" } },
          "target.environmentId",
        ],
      ] as const) {
        const error = yield* decode(input).pipe(Effect.flip);
        expect(error.message).toContain(field);
      }
    }),
);
