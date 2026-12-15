import {
  importPrompt,
  mappingShape,
  tailorPrompt,
  objectShape,
} from "@paperkite/core/ApplicationPrompts";
import {
  Fields,
  Mappings,
  type AnalysisSettings,
  type DocumentRequest,
} from "@paperkite/contracts/documents";
import { canTailor, checkMappings, validFields, visibleEntries } from "@paperkite/core/Documents";
import {
  ModelSelection,
  isProviderTextGenerationCapable,
  PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
} from "@t3tools/contracts";
import * as TextGenerationOperations from "@t3tools/provider-core/server/textGenerationOperations";
import * as Context from "effect/Context";
import * as Layer from "effect/Layer";
import * as FileSystem from "effect/FileSystem";
import * as TextGenerators from "../../textGeneration/TextGenerators.ts";
import * as ProviderInstallationGate from "../../provider/ProviderInstallationGate.ts";
import * as ProviderInstanceRegistry from "../../provider/ProviderInstanceRegistry.ts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { readApplicantBackground } from "./ApplicantBackground.ts";
import { analyzeText } from "./StructuredAnalysis.ts";

const decodeMappings = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ mappings: Mappings })),
);
const decodeFields = Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({ fields: Fields })));
const string = { type: "string" };
const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const modelOutput = Schema.Struct({
  mappings: Schema.Array(
    Schema.Struct({
      index: Schema.Int,
      match: Schema.String,
      label: Schema.String,
      source: Schema.String,
    }),
  ),
});
const decodeSelection = Schema.decodeEffect(ModelSelection);
const validateMappings = Schema.decodeUnknownEffect(Mappings);
type Selection = NonNullable<AnalysisSettings["selection"]>;
export class DocumentModel extends Context.Service<
  DocumentModel,
  {
    readonly generate: <S extends Schema.Top & { readonly DecodingServices: never }>(
      selection: Selection,
      prompt: string,
      outputSchema: S,
    ) => Effect.Effect<S["Type"], "agent">;
  }
>()("t3/paperkite/integration/DocumentAnalysis/DocumentModel") {}

export const layer = Layer.effect(
  DocumentModel,
  Effect.gen(function* () {
    const registry = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
    const gate = yield* ProviderInstallationGate.ProviderInstallationGate;
    const generators = yield* TextGenerators.TextGenerators;
    const fs = yield* FileSystem.FileSystem;
    const generate = Effect.fn("DocumentModel.generate")(
      function* <S extends Schema.Top & { readonly DecodingServices: never }>(
        selection: Selection,
        prompt: string,
        outputSchema: S,
      ) {
        const modelSelection = yield* decodeSelection(selection);
        const { instanceId, model } = modelSelection;
        const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "paperkite-analysis-" });
        const request = {
          operation: "analyzeDocument",
          cwd,
          modelSelection,
          prompt,
          outputSchema,
        } as const;
        const generator = yield* generators.runner(instanceId);
        if (generator) return yield* generator(request);
        const instance = yield* registry.getInstance(instanceId);
        if (
          !instance ||
          !instance.enabled ||
          !(instance.driverKind === "codex" || instance.driverKind === "claudeAgent")
        )
          return yield* Effect.fail("agent");
        const status = yield* instance.snapshot.getSnapshot;
        if (
          !status.enabled ||
          !isProviderTextGenerationCapable(status) ||
          !status.models.some((m) => m.slug === model && m.supportsTextGeneration !== false)
        )
          return yield* Effect.fail("agent");
        const run = TextGenerationOperations.structuredRunner(instance.textGeneration);
        if (!run) return yield* Effect.fail("agent");
        return yield* gate.execute(instanceId, run(request));
      },
      Effect.scoped,
      Effect.mapError(() => "agent" as const),
    );
    return DocumentModel.of({ generate });
  }),
);

export const analyzeDocument = Effect.fn("DocumentAnalysis.analyze")(function* (
  request: Extract<DocumentRequest, { action: "analyze" }>,
  selection: AnalysisSettings["selection"],
) {
  const { kind, segments } = request;
  if (segments.join("").length > 80000) return yield* Effect.fail("invalid" as const);
  const prompt = importPrompt(
    kind,
    yield* encode(segments.map((text, index) => ({ index, text }))),
    selection !== null,
  );
  const mappings = selection
    ? yield* (yield* DocumentModel)
        .generate(selection, prompt, modelOutput)
        .pipe(Effect.flatMap((output) => validateMappings(output.mappings)))
    : (yield* decodeMappings(yield* analyzeText(prompt, mappingShape))).mappings;
  if (mappings.some((m) => m.source === "signature") || !checkMappings(segments, mappings))
    return yield* Effect.fail("agent" as const);
  return mappings;
});

export const tailorDocument = Effect.fn("DocumentAnalysis.tailor")(function* (
  request: Extract<DocumentRequest, { action: "tailor" }>,
  application: { company: string; position: string; posting: string },
) {
  const fields = request.fields
    .filter(canTailor)
    .map((field) => ({ key: field.key, label: field.label, entries: visibleEntries(field) }));
  if (!fields.length || !validFields(request.fields)) return yield* Effect.fail("invalid" as const);
  const prompt = tailorPrompt(
    request.kind,
    yield* readApplicantBackground(request.applicationId),
    yield* encode({
      fields,
      company: application.company,
      position: application.position,
      posting: application.posting,
    }),
  );
  if (prompt.length > PROVIDER_SEND_TURN_MAX_INPUT_CHARS)
    return yield* Effect.fail("contextLimit" as const);
  const result = yield* analyzeText(
    prompt,
    objectShape({
      fields: {
        type: "array",
        items: objectShape({
          key: string,
          label: string,
          entries: { type: "array", items: string },
        }),
      },
    }),
  );
  const decoded = yield* decodeFields(result);
  if (!validFields(decoded.fields, fields)) return yield* Effect.fail("agent" as const);
  return request.fields.map((field) => {
    const next = decoded.fields.find((item) => item.key === field.key);
    if (!next || next.entries.length !== visibleEntries(field).length) return field;
    let visible = 0;
    return {
      ...field,
      entries: field.entries.map((entry, i) =>
        field.hidden?.includes(i) ? entry : next.entries[visible++]!,
      ),
    };
  });
});
