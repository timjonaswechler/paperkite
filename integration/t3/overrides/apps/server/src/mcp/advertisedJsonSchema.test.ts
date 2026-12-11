import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { McpSchema, McpServer, Tool, Toolkit } from "effect/ai";

import { advertisedJsonSchema } from "./advertisedJsonSchema.ts";
import * as McpHttpServer from "./McpHttpServer.ts";
import * as McpToolAccess from "./McpToolAccess.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";
import * as Runtime from "../paperkite/integration/Runtime.ts";
import { ThemeToolkit } from "./toolkits/theme/tools.ts";
import { EnvironmentToolkit } from "./toolkits/environment/tools.ts";
import { OrchestratorToolkit } from "./toolkits/orchestrator/tools.ts";
import { ProjectToolkit } from "./toolkits/project/tools.ts";
import { ThreadToolkit } from "./toolkits/thread/tools.ts";

it("drops JSON noise, merges tagged unions, and keeps null where it is required", () => {
  const Every = Schema.Struct({ ms: Schema.Int });
  const tool = Tool.make("example", {
    parameters: Schema.Struct({
      threadId: Schema.optional(Schema.NullOr(Schema.String)),
      beforeRunId: Schema.NullOr(Schema.String),
      limit: Schema.optional(Schema.Int),
      every: Schema.Union([Every, Schema.fromJsonString(Every)]),
      target: Schema.optional(
        Schema.NullOr(
          Schema.Union([
            Schema.Struct({ kind: Schema.Literal("url"), url: Schema.String }),
            Schema.Struct({ kind: Schema.Literal("number"), number: Schema.Int }),
          ]),
        ),
      ),
    }),
  });

  expect(advertisedJsonSchema(tool)).toEqual({
    type: "object",
    properties: {
      threadId: { type: "string" },
      beforeRunId: { anyOf: [{ type: "string" }, { type: "null" }] },
      limit: { type: "integer" },
      every: { type: "object", properties: { ms: { type: "integer" } }, required: ["ms"] },
      target: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["url", "number"] },
          url: { type: "string" },
          number: { type: "integer" },
        },
        required: ["kind"],
      },
    },
    required: ["beforeRunId", "every"],
  });
});

it("constructs MCP advertisements from actual product tool inputs", () => {
  for (const toolkit of [EnvironmentToolkit, OrchestratorToolkit, ProjectToolkit, ThreadToolkit]) {
    for (const tool of Object.values(toolkit.tools)) {
      const inputSchema = advertisedJsonSchema(tool);
      expect(() => new McpSchema.Tool({ name: tool.name, inputSchema }), tool.name).not.toThrow();
    }
  }
});

it("retains empty-input and explicit closed-schema constraints", () => {
  expect(advertisedJsonSchema(EnvironmentToolkit.tools.t3_environment_read)).toEqual({
    type: "object",
    not: { type: "null" },
  });
  const input = {
    type: "object",
    properties: { query: { $ref: "#/$defs/query" } },
    required: ["query"],
    additionalProperties: false,
    allOf: [{ propertyNames: { pattern: "^[a-z]+$" } }],
    $defs: { query: { type: "string", minLength: 1 } },
  };
  const tool = Tool.dynamic("closed_schema", { parameters: input });
  expect(advertisedJsonSchema(tool)).toEqual(input);
});

it.effect("refuses raw legacy selectors in SDK calls before a local metadata handler", () => {
  const handled: Array<{ readonly name: string; readonly params: unknown }> = [];
  const success = Schema.Struct({ label: Schema.String });
  const tools = Toolkit.make(
    Tool.make("t3_environment_read", {
      parameters: EnvironmentToolkit.tools.t3_environment_read.parametersSchema,
      success,
      failure: EnvironmentToolkit.tools.t3_environment_read.failureSchema,
      failureMode: "return",
    }),
    Tool.make("orchestrator_capabilities", {
      parameters: OrchestratorToolkit.tools.orchestrator_capabilities.parametersSchema,
      success,
      failure: OrchestratorToolkit.tools.orchestrator_capabilities.failureSchema,
      failureMode: "return",
    }),
  );
  const record = (name: string) =>
    McpToolAccess.reads((params: unknown) =>
      Effect.sync(() => {
        handled.push({ name, params });
        return { label: "Local metadata fixture" };
      }),
    );
  const registration = McpHttpServer.toolkitRegistration(
    tools,
    McpToolAccess.toLayer(tools, {
      t3_environment_read: record("metadata"),
      orchestrator_capabilities: record("capabilities"),
    }),
  ).pipe(Layer.provideMerge(McpHttpServer.layerInProcessMcpServer));
  const client = McpSchema.McpServerClient.of({
    clientId: 1,
    clientCapabilities: {},
    clientInfo: { name: "schema-regression", version: "1.0.0" },
    protocolVersion: "2025-06-18",
    initializePayload: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "schema-regression", version: "1.0.0" },
    },
    getClient: Effect.die("No external transport is used"),
  });
  return Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    for (const name of ["t3_environment_read", "orchestrator_capabilities"]) {
      for (const environmentId of ["remote", "primary"]) {
        const result = yield* server
          .callTool({ name, arguments: { environmentId } })
          .pipe(Effect.result);
        expect(result).toMatchObject({ _tag: "Failure", failure: { _tag: "InvalidParams" } });
      }
    }
    const invalidValue = yield* server
      .callTool({
        name: "orchestrator_capabilities",
        arguments: { search: 42 },
      })
      .pipe(Effect.result);
    expect(invalidValue).toMatchObject({ _tag: "Failure", failure: { _tag: "InvalidParams" } });
    expect(handled).toEqual([]);
    yield* server.callTool({ name: "t3_environment_read", arguments: {} });
    yield* server.callTool({ name: "orchestrator_capabilities", arguments: { search: "fixture" } });
    expect(handled).toEqual([
      { name: "metadata", params: {} },
      { name: "capabilities", params: { search: "fixture" } },
    ]);
  }).pipe(
    Effect.provide(registration),
    Effect.provideService(McpSchema.McpServerClient, client),
    Effect.provideService(Runtime.Profile, undefined),
    Effect.provideService(McpInvocationContext.McpInvocationContext, {
      requestNamespace: "schema-regression",
      capabilities: new Set<McpInvocationContext.McpCapability>(),
      issuedAt: 0,
      thread: undefined,
      client: {
        sessionId: "schema-regression",
        publicOperator: true,
        label: "Fixture",
        access: "read-only",
      },
    }),
  );
});

it("advertises only string enum values, which Gemini requires", () => {
  const enumValues: Array<unknown> = [];
  const collect = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(collect);
    if (typeof node !== "object" || node === null) return;
    for (const [key, value] of Object.entries(node)) {
      if (key === "enum" && Array.isArray(value)) enumValues.push(...value);
      else collect(value);
    }
  };
  collect(advertisedJsonSchema(ThemeToolkit.tools.t3_theme_set));

  expect(enumValues.filter((value) => typeof value !== "string")).toEqual([]);
});
