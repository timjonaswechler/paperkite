import {
  sources,
  type DocumentRequest,
  type DocumentResult,
  type Original,
} from "@paperkite/contracts/documents";
import {
  checkMappings,
  defaultFields,
  isProfile,
  populate,
  suggestions,
  validFields,
} from "@paperkite/core/Documents";
import { makeStore } from "@paperkite/core/DocumentStore";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import { analyzeDocument, tailorDocument } from "./DocumentAnalysis.ts";
import { renderDocument } from "./DocumentRenderer.ts";
import { readSource } from "./DocumentSource.ts";
import * as Runtime from "./Runtime.ts";

export class Documents extends Context.Service<
  Documents,
  {
    readonly execute: (request: DocumentRequest) => Effect.Effect<DocumentResult>;
  }
>()("t3/paperkite/integration/Documents") {}

const invalid = Effect.fail("invalid" as const);
const sourceFor = (original: Original) =>
  Effect.tryPromise({ try: () => readSource(original), catch: () => "invalid" as const });
const make = Effect.gen(function* () {
  const store = yield* makeStore;
  const sql = yield* SqlClient.SqlClient;
  const env = yield* HostProcess.Environment;
  const path = yield* Path.Path;
  const profile = yield* Runtime.Profile;
  const gate = yield* Semaphore.make(2);
  const agentGate = yield* Semaphore.make(1);
  const render = Effect.fn("Documents.render")(function* (
    format: Original["format"],
    bytes: Uint8Array,
  ) {
    if (!env.PAPERKITE_ROOT) return yield* Effect.fail("renderer" as const);
    const image = path.join(env.PAPERKITE_ROOT, ".local/t3/document-renderer");
    return yield* renderDocument(image, format, bytes).pipe(
      Effect.scoped,
      Effect.timeout("25 seconds"),
      Effect.mapError(() => "renderer" as const),
    );
  });
  const application = Effect.fn("Documents.application")(function* (id: string) {
    const [row] = yield* sql<{
      company: string;
      position: string;
      contact: string;
      posting: string;
    }>`SELECT company,position,contact,posting FROM paperkite_applications WHERE id=${id}`;
    return row ?? (yield* invalid);
  });
  const process = Effect.fn("Documents.process")(function* (request: DocumentRequest) {
    if (request.action === "library")
      return {
        type: "library",
        library: yield* store.library(request.applicationId, request.kind),
      } as const;
    if (request.action === "inspect") {
      const source = yield* sourceFor(request.original);
      const input = yield* Effect.tryPromise({
        try: () => source.populate([], []),
        catch: () => "invalid" as const,
      });
      const pdf = yield* render(request.original.format, input).pipe(
        Effect.orElseSucceed(() => null),
      );
      return {
        type: "inspection",
        segments: source.segments,
        mappings: source.mappings ?? suggestions(source.segments),
        pdf,
      } as const;
    }
    if (request.action === "analyze" || request.action === "tailor") {
      if (profile?.profile !== "native") return yield* Effect.fail("agent" as const);
      if (request.action === "analyze") {
        const mappings = yield* analyzeDocument(request).pipe(
          Effect.scoped,
          Effect.timeout("90 seconds"),
          Effect.mapError(() => "agent" as const),
        );
        return { type: "analysis", mappings } as const;
      }
      const fields = yield* tailorDocument(request, yield* application(request.applicationId)).pipe(
        Effect.scoped,
        Effect.timeout("90 seconds"),
        Effect.mapError(() => "agent" as const),
      );
      return { type: "fields", fields } as const;
    }
    if (request.action === "import" || request.action === "profile") {
      if (
        !validFields(request.profile.fields) ||
        !request.profile.fields.every(
          (f) => !f.hidden && sources.some((s) => s === f.key) && isProfile(f.key),
        )
      )
        return yield* invalid;
      if (request.action === "import") {
        const { original, template, mappings } = request;
        const source = yield* sourceFor(original);
        if (
          template.format !== original.format ||
          !mappings.length ||
          !checkMappings(source.segments, mappings) ||
          !validFields(defaultFields(mappings))
        )
          return yield* invalid;
        yield* store.importTemplate(template, original, mappings, request.profile);
      } else yield* store.saveProfile(request.profile);
      return { type: "saved" } as const;
    }
    if (request.action === "pdf" || request.action === "preview") {
      const document =
        request.action === "preview"
          ? request
          : yield* store.snapshot(request.applicationId, request.kind);
      if (
        !document ||
        (request.action === "pdf" &&
          (!("revision" in document) || request.revision !== document.revision))
      )
        return yield* Effect.fail("conflict" as const);
      const { mappings } = yield* store.template(document.templateId);
      const original = yield* store.original(document.templateId);
      const source = yield* sourceFor(original);
      const input = yield* Effect.tryPromise({
        try: () => source.populate(mappings, document.fields),
        catch: () => "invalid" as const,
      });
      return { type: "pdf", data: yield* render(original.format, input) } as const;
    }
    const app = yield* application(request.applicationId);
    const { mappings, kind } = yield* store.template(
      request.action === "open" ? request.templateId : request.document.templateId,
    );
    if (request.kind !== kind) return yield* invalid;
    const defaults = defaultFields(mappings);
    if (request.action === "open") {
      const profile = yield* store.readProfile();
      return { type: "fields", fields: populate(defaults, profile.fields, app) } as const;
    }
    if (!validFields(request.document.fields, defaults)) return yield* invalid;
    yield* store.save(request.applicationId, kind, request.document);
    return { type: "saved" } as const;
  });
  const services = yield* Effect.context<Effect.Services<ReturnType<typeof process>>>();
  return Documents.of({
    execute: (request) => {
      const limit = request.action === "analyze" || request.action === "tailor" ? agentGate : gate;
      return process(request).pipe(
        Effect.provide(services),
        limit.withPermits(1),
        Effect.catch((error) =>
          Effect.succeed({
            type: "error" as const,
            reason: typeof error === "string" ? error : ("storage" as const),
          }),
        ),
      );
    },
  });
});
export const layer = Layer.effect(Documents, make);
