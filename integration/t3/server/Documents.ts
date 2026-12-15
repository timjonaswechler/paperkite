import {
  Mappings,
  type DocumentBuild,
  type ImportDraft,
  type ProfileField,
  type DocumentRequest,
  type DocumentResult,
  type Original,
} from "@paperkite/contracts/documents";
import {
  checkMappings,
  defaultFields,
  populate,
  relocateMappings,
  suggestions,
  validFields,
  validProfile,
} from "@paperkite/core/Documents";
import { makeStore } from "@paperkite/core/DocumentStore";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import { manageContext } from "./ChatContext.ts";
import * as DocumentAnalysis from "./DocumentAnalysis.ts";
import { installPackages } from "./TexPackages.ts";
import {
  missingStyles,
  proofPageCount,
  renderDocument,
  rendererVersion,
  unavailableFonts,
} from "./DocumentRenderer.ts";
import { decodeSignature } from "./Signature.ts";
import { readSource } from "./DocumentSource.ts";
import { ProjectQuestion } from "./TexDependencies.ts";
import * as Runtime from "./Runtime.ts";

export class Documents extends Context.Service<
  Documents,
  {
    readonly execute: (request: DocumentRequest) => Effect.Effect<DocumentResult>;
  }
>()("t3/paperkite/integration/Documents") {}

const invalid = Effect.fail("invalid" as const);
const checkSignature = (fields: readonly ProfileField[], required = false, sample?: string) =>
  Effect.try({
    try: () => {
      if (sample !== undefined) decodeSignature(sample);
      for (const field of fields) {
        if (field.key !== "signature") {
          if (field.signature !== undefined) throw new Error("Unexpected signature");
        } else if (field.signature !== undefined) decodeSignature(field.signature);
        else if (required) throw new Error("Missing signature");
      }
    },
    catch: () => "signature" as const,
  });
function renderFormat(format: Original["format"], fields: readonly ProfileField[]) {
  return format === "tex" && fields.some((field) => field.key === "signature") ? "zip" : format;
}

const isQuestion = Schema.is(ProjectQuestion);
const isMappings = Schema.is(Mappings);
const sourceFor = (
  original: Original,
  selected?: string | null,
  options?: Parameters<typeof readSource>[2],
) =>
  Effect.tryPromise({
    try: () => readSource(original, selected, options),
    catch: (cause) => (isQuestion(cause) ? cause : ("invalid" as const)),
  });
type Renderer = (
  image: string | undefined,
  format: Original["format"],
  bytes: Uint8Array,
  build?: DocumentBuild,
) => ReturnType<typeof renderDocument>;
const make = (renderer: Renderer) =>
  Effect.gen(function* () {
    const store = yield* makeStore;
    const sql = yield* SqlClient.SqlClient;
    const env = yield* HostProcess.Environment;
    const path = yield* Path.Path;
    const profile = yield* Runtime.Profile;
    const gate = yield* Semaphore.make(2);
    const downloadGate = yield* Semaphore.make(1);
    const agentGate = yield* Semaphore.make(1);
    const image = env.PAPERKITE_ROOT
      ? path.join(env.PAPERKITE_ROOT, ".local/t3/document-renderer")
      : undefined;
    const render = Effect.fn("Documents.render")(function* (
      format: Original["format"],
      bytes: Uint8Array,
      build?: DocumentBuild,
    ) {
      if (
        build?.version &&
        (!image || build.version !== (yield* rendererVersion(image, build.engine)))
      )
        return yield* Effect.fail("buildChanged" as const);
      return yield* renderer(image, format, bytes, build).pipe(
        Effect.scoped,
        Effect.timeout("25 seconds"),
        Effect.mapError((cause) => (isQuestion(cause) ? cause : ("renderer" as const))),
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
      if (request.action === "chatContext") return yield* manageContext(request);
      if (request.action === "library") {
        const { applicationId, kind } = request;
        const library = yield* store.library(applicationId, kind);
        if (applicationId && !library.document) {
          const [pinned] = yield* sql<{
            templateId: string;
          }>`SELECT templateId FROM paperkite_application_templates WHERE applicationId=${applicationId} AND kind=${kind}`;
          if (pinned) {
            const { mappings } = yield* store.template(pinned.templateId);
            const fields = populate(
              defaultFields(mappings),
              library.profile.fields,
              yield* application(applicationId),
            );
            return {
              type: "library",
              library: { ...library, initialDraft: { ...pinned, revision: 0, fields } },
            } as const;
          }
        }
        return { type: "library", library } as const;
      }
      if (request.action === "analysisSettings")
        return {
          type: "settings",
          settings: yield* store.analysisSettings(request.purpose),
        } as const;
      if (request.action === "saveAnalysisSettings") {
        return {
          type: "settings",
          settings: yield* store.saveAnalysisSettings(request.settings, request.purpose),
        } as const;
      }
      if (
        request.action === "selectTemplate" ||
        request.action === "renameTemplate" ||
        request.action === "deleteTemplate"
      ) {
        if (request.action === "selectTemplate")
          yield* store.selectTemplate(request.kind, request.id, request.previous);
        else if (request.action === "renameTemplate")
          yield* store.renameTemplate(request.id, request.previous, request.name);
        else yield* store.deleteTemplate(request.id, request.previous);
        return { type: "saved" } as const;
      }
      if (request.action === "imports")
        return { type: "imports", ...(yield* store.catalog(request.kind)) } as const;
      if (request.action === "template")
        return { type: "template", ...(yield* store.details(request.id)) } as const;
      if (request.action === "original") {
        const { format, data } = yield* store.original(request.id);
        return { type: "original", original: { format, data } } as const;
      }
      if (
        request.action === "beginImport" ||
        request.action === "reviseTemplate" ||
        request.action === "installTex" ||
        request.action === "setEngine" ||
        request.action === "enableScript" ||
        request.action === "selectRoot" ||
        request.action === "replaceImport" ||
        request.action === "resumeImport"
      ) {
        const { id } = request;
        const base =
          request.action === "reviseTemplate"
            ? {
                ...(yield* store.template(request.baseId)),
                ...(yield* store.original(request.baseId)),
                baseId: request.baseId,
              }
            : null;
        const previous = request.action === "beginImport" || base ? null : yield* store.pending(id);
        if (
          "revision" in request &&
          (request.revision === 0 || request.revision !== previous?.revision)
        )
          return yield* Effect.fail("conflict" as const);
        const { format, data } = "original" in request ? request.original : (base ?? previous!);
        const configuring =
          request.action === "enableScript" ||
          request.action === "setEngine" ||
          request.action === "installTex";
        const resume = request.action === "resumeImport";
        const office = format === "docx" || format === "odt";
        if (configuring && office) return yield* invalid;
        const chosen =
          request.action === "selectRoot"
            ? request.main
            : resume || configuring
              ? previous!.main
              : base
                ? (base.main ?? undefined)
                : null;
        if (request.action === "selectRoot" && format !== "zip") return yield* invalid;
        const legacy = (resume || configuring || !!base) && !(base ?? previous)?.build;
        const source = yield* sourceFor({ format, data }, chosen, { partial: true, legacy }).pipe(
          Effect.catch((cause) =>
            isQuestion(cause)
              ? Effect.succeed({
                  main: cause.main,
                  roots: cause.roots,
                  files: cause.files,
                  missing: cause.missing,
                  fonts: [],
                  script: undefined,
                  xetex: false,
                  segments: [],
                  mappings: [],
                })
              : invalid,
          ),
        );
        const { main, roots, files, segments } = source;
        const defaults: DocumentBuild = {
          engine: office ? "writer" : source.xetex ? "xelatex" : "pdflatex",
          release: "2025",
          packages: [],
        };
        // Consent is bound to this exact upload and root. A new version always
        // requires a fresh decision before it can run the project's shell script.
        const inherited = base?.build;
        let build =
          legacy && format === "docx"
            ? undefined
            : resume || configuring
              ? (previous!.build ?? defaults)
              : inherited
                ? {
                    ...defaults,
                    packages: inherited.packages,
                    engine: inherited.engine === "script" ? defaults.engine : inherited.engine,
                  }
                : defaults;
        if (configuring) {
          if (format === "zip" && !main) return yield* invalid;
          const current = build ?? defaults;
          if (
            request.action === "enableScript" &&
            (!request.confirmed || !source.script?.trim() || format !== "zip")
          )
            return yield* invalid;
          if (request.action === "installTex") {
            if (!image || !request.confirmed) return yield* invalid;
            yield* installPackages(image, request.packages);
          }
          build = {
            release: current.release,
            engine:
              request.action === "setEngine"
                ? request.engine
                : request.action === "enableScript"
                  ? "script"
                  : current.engine,
            packages:
              request.action === "installTex"
                ? [...new Set([...current.packages, ...request.packages])]
                : current.packages,
          };
        }
        const name =
          request.action === "beginImport" ? request.name : (base?.name ?? previous!.draft.name);
        const kind =
          request.action === "beginImport" ? request.kind : (base?.kind ?? previous!.kind);
        const baseId = base?.baseId ?? previous?.baseId ?? null;
        const restored =
          request.action === "replaceImport"
            ? relocateMappings(segments, previous!.draft.mappings)
            : null;
        const draft: ImportDraft =
          resume || configuring
            ? previous!.draft
            : restored
              ? { ...previous!.draft, mappings: restored, reviewing: false }
              : {
                  name,
                  mappings: base?.mappings ?? source.mappings ?? suggestions(segments),
                  reviewing: false,
                  profile: null,
                };
        const revision = previous?.revision ?? 0;
        if (!resume)
          yield* store.putImport({
            id,
            revision,
            kind,
            format,
            data,
            main,
            draft,
            baseId,
            ...(build ? { build } : {}),
          });
        return {
          type: "session",
          analysis: yield* store.analysisSettings(),
          id,
          baseId,
          ...(baseId
            ? {
                baseHasSignature: (base ?? (yield* store.template(baseId))).mappings.some(
                  (m) => m.source === "signature",
                ),
              }
            : {}),
          revision: resume ? revision : revision + 1,
          format,
          main,
          roots,
          files,
          unavailableFonts: yield* unavailableFonts(image, source.fonts),
          missing: source.missing,
          ...(build ? { build } : {}),
          ...(source.script ? { script: source.script } : {}),
          segments,
          draft,
          proof: resume ? previous!.proof : null,
          profile: yield* store.readProfile(),
        } as const;
      }
      if (request.action === "discardImport") {
        yield* store.discard(request);
        return { type: "saved" } as const;
      }
      if (request.action === "editImport") {
        yield* checkSignature(request.draft.profile?.fields ?? [], false, request.draft.signature);
        yield* store.changeImport(request, { draft: request.draft });
        return { type: "saved" } as const;
      }
      if (request.action === "approveImport") {
        return { type: "approved", template: yield* store.approve(request) } as const;
      }
      if (request.action === "checkImport" || request.action === "previewImport") {
        const entry = yield* store.pending(request.id);
        if (
          entry.revision !== request.revision &&
          (request.action === "checkImport" || entry.build?.engine === "script")
        )
          return yield* Effect.fail("conflict" as const);
        const source = yield* sourceFor(entry, entry.main, {
          legacy: !entry.build,
          script: entry.build?.engine === "script",
        });
        const check = request.action === "checkImport";
        const { name, profile: proposed, reviewing } = entry.draft;
        const mappings = check ? entry.draft.mappings : [];
        const defaults = defaultFields(mappings);
        if (check) {
          if (
            !name.trim() ||
            (!entry.baseId && (!reviewing || !proposed || !validProfile(proposed.fields))) ||
            (entry.baseId && proposed) ||
            !isMappings(mappings) ||
            !mappings.length ||
            !checkMappings(source.segments, mappings) ||
            !validFields(defaults)
          )
            return yield* invalid;
          if (proposed && (yield* store.readProfile()).revision !== proposed.revision)
            return yield* Effect.fail("conflict" as const);
        }
        const fields = check ? yield* store.checkFields(entry) : [];
        yield* checkSignature(fields, true);
        const bytes = yield* Effect.tryPromise({
          try: () => source.populate(mappings, fields),
          catch: () => "invalid" as const,
        });
        const data = yield* render(renderFormat(entry.format, fields), bytes, entry.build).pipe(
          Effect.catch((error) =>
            Effect.gen(function* () {
              if (
                !image ||
                !isQuestion(error) ||
                entry.build?.engine === "script" ||
                !error.missing.some((name) => name.endsWith(".sty"))
              )
                return yield* Effect.fail(error);
              const others = yield* missingStyles(image, source.styles, entry.build);
              return yield* new ProjectQuestion({
                main: error.main,
                roots: error.roots,
                files: error.files,
                missing: [...new Set([...error.missing, ...others])],
              });
            }),
          ),
        );
        if (check) {
          const build =
            entry.build && image
              ? { ...entry.build, version: yield* rendererVersion(image, entry.build.engine) }
              : entry.build;
          const pageCount = image ? yield* proofPageCount(image, data) : null;
          yield* store.changeImport(request, {
            proof: data,
            pageCount,
            ...(build ? { build } : {}),
          });
        }
        return { type: "pdf", data } as const;
      }
      if (request.action === "inspect") {
        const source = yield* sourceFor(request.original, null);
        const input = yield* Effect.tryPromise({
          try: () => source.populate([], []),
          catch: () => "invalid" as const,
        });
        const pdf = yield* render(
          request.original.format,
          input,
          source.xetex ? { engine: "xelatex", release: "2025", packages: [] } : undefined,
        ).pipe(Effect.orElseSucceed(() => null));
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
          const settings = yield* store.analysisSettings();
          if (!settings.enabled || settings.revision !== request.settingsRevision)
            return yield* Effect.fail("conflict" as const);
          const mappings = yield* DocumentAnalysis.analyzeDocument(
            request,
            settings.selection,
          ).pipe(
            Effect.scoped,
            Effect.timeout("90 seconds"),
            Effect.mapError(() => "agent" as const),
          );
          return { type: "analysis", mappings } as const;
        }
        const fields = yield* DocumentAnalysis.tailorDocument(
          request,
          yield* application(request.applicationId),
        ).pipe(
          Effect.scoped,
          Effect.timeout("90 seconds"),
          Effect.mapError((error) =>
            error === "contextLimit" || error === "storage" ? error : ("agent" as const),
          ),
        );
        return { type: "fields", fields } as const;
      }
      if (request.action === "profile") {
        yield* checkSignature(request.profile.fields);
        yield* store.saveProfile(request.profile);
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
        yield* checkSignature(document.fields, true);
        const original = yield* store.original(document.templateId);
        const source = yield* sourceFor(original, original.main ?? undefined, {
          legacy: !original.build,
          script: original.build?.engine === "script",
        });
        const input = yield* Effect.tryPromise({
          try: () => source.populate(mappings, document.fields),
          catch: () => "invalid" as const,
        });
        return {
          type: "pdf",
          data: yield* render(
            renderFormat(original.format, document.fields),
            input,
            original.build,
          ),
        } as const;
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
      yield* checkSignature(request.document.fields, true);
      yield* store.save(request.applicationId, kind, request.document);
      return { type: "saved" } as const;
    });
    const services = yield* Effect.context<Effect.Services<ReturnType<typeof process>>>();
    return Documents.of({
      execute: (request) => {
        const limit =
          request.action === "installTex"
            ? downloadGate
            : request.action === "analyze" || request.action === "tailor"
              ? agentGate
              : gate;
        return process(request).pipe(
          Effect.provide(services),
          limit.withPermits(1),
          Effect.catch((error) =>
            Effect.succeed<DocumentResult>(
              isQuestion(error)
                ? { type: "question", roots: error.roots, missing: error.missing }
                : { type: "error", reason: typeof error === "string" ? error : "storage" },
            ),
          ),
        );
      },
    });
  });
export const layerWithRenderer = (renderer: Renderer) =>
  Layer.effect(Documents, make(renderer)).pipe(
    Layer.provide(
      Layer.succeed(DocumentAnalysis.DocumentModel, {
        generate: () => Effect.fail("agent" as const),
      }),
    ),
  );
export const layer = Layer.effect(Documents, make(renderDocument)).pipe(
  Layer.provide(DocumentAnalysis.layer),
);
