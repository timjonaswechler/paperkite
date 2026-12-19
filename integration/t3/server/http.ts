import { SubmissionRequest, SubmissionResult } from "@paperkite/contracts/submissions";
import * as Submissions from "./Submissions.ts";
import * as CoverLetters from "./CoverLetters.ts";
import { SetupChoice, SetupStatus } from "@paperkite/contracts/setup";
import { finishSetup, readSetup } from "@paperkite/core/Setup";
import { TitlePrompts } from "@paperkite/contracts/titlePrompts";
import { titlePrompts } from "./TitlePrompts.ts";
import { PackageRequest, PackageResult } from "@paperkite/contracts/packages";
import * as Packages from "./Packages.ts";
import { AttachmentRequest, AttachmentResult } from "@paperkite/contracts/attachments";
import * as Attachments from "./Attachments.ts";
import {
  LetterRequest,
  LetterResult,
  LetterStatus,
  DocumentRequest,
  DocumentResult,
} from "@paperkite/contracts/documents";
import * as Documents from "./Documents.ts";
import {
  Application,
  ApplicationInput,
  ApplicationSave,
  ApplicationSaveResult,
  PostingRequest,
  AnalysisCommand,
  AnalysisResult,
  PostingSummary,
  PostingResult,
  applicationProject,
} from "@t3tools/contracts/single-server/applications";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as ServerConfig from "../../config.ts";
import { listApplications } from "./Applications.ts";
import { RuntimeStatus } from "@paperkite/contracts/runtime";
import * as RuntimePolicy from "@paperkite/core/RuntimePolicy";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { ServerBrowser } from "../../preview/ServerBrowser.ts";
import { importPosting } from "./JobPosting.ts";
import * as PostingAnalyses from "./PostingAnalyses.ts";
import * as Runtime from "./Runtime.ts";

const api = HttpApi.make("paperkite").add(
  HttpApiGroup.make("runtime").add(
    HttpApiEndpoint.get("setup", "/api/paperkite/setup", { success: SetupStatus }),
    HttpApiEndpoint.post("finishSetup", "/api/paperkite/setup", {
      payload: SetupChoice,
      success: SetupStatus,
    }),
    HttpApiEndpoint.post("submission", "/api/paperkite/submissions", {
      payload: SubmissionRequest,
      success: SubmissionResult,
    }),
    HttpApiEndpoint.post("package", "/api/paperkite/packages", {
      payload: PackageRequest,
      success: PackageResult,
    }),
    HttpApiEndpoint.post("attachment", "/api/paperkite/attachments", {
      payload: AttachmentRequest,
      success: AttachmentResult,
    }),
    HttpApiEndpoint.post("document", "/api/paperkite/documents", {
      payload: DocumentRequest,
      success: DocumentResult,
    }),
    HttpApiEndpoint.post("importPosting", "/api/paperkite/applications/import", {
      payload: PostingRequest,
      success: PostingResult,
    }),
    HttpApiEndpoint.get("preparations", "/api/paperkite/applications/preparations", {
      success: Schema.Struct({
        postings: Schema.Array(PostingSummary),
        letters: Schema.Array(LetterStatus),
      }),
    }),
    HttpApiEndpoint.post("letter", "/api/paperkite/applications/letter", {
      payload: LetterRequest,
      success: LetterResult,
    }),
    HttpApiEndpoint.get("analyses", "/api/paperkite/applications/analyses", {
      success: Schema.Array(PostingSummary),
    }),
    HttpApiEndpoint.post("analysis", "/api/paperkite/applications/analysis", {
      payload: AnalysisCommand,
      success: AnalysisResult,
    }),
    HttpApiEndpoint.get("applications", "/api/paperkite/applications", {
      success: Schema.Array(Application),
    }),
    HttpApiEndpoint.post("saveApplication", "/api/paperkite/applications", {
      payload: ApplicationSave,
      success: ApplicationSaveResult,
    }),
    HttpApiEndpoint.get("titlePrompts", "/api/paperkite/prompts/thread-title", {
      success: TitlePrompts,
    }),
    HttpApiEndpoint.get("status", "/api/paperkite/runtime", {
      success: RuntimeStatus,
    }),
  ),
);

const handlers = HttpApiBuilder.group(
  api,
  "runtime",
  Effect.fnUntraced(function* (group) {
    const policy = yield* RuntimePolicy.RuntimePolicy;
    const submissions = yield* Submissions.Submissions;
    const packages = yield* Packages.Packages;
    const attachments = yield* Attachments.Attachments;
    const documents = yield* Documents.Documents;
    const browser = yield* ServerBrowser;
    const letters = yield* CoverLetters.CoverLetters;
    const analyses = yield* PostingAnalyses.PostingAnalyses;
    const sql = yield* SqlClient.SqlClient;
    const path = yield* Path.Path;
    const config = yield* ServerConfig.ServerConfig;
    const present = (row: ApplicationInput): Application => ({
      ...row,
      workspaceRoot: path.join(config.cwd, applicationProject(row.id)),
    });
    return group
      .handle("setup", () =>
        readSetup().pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie),
      )
      .handle("finishSetup", ({ payload }) =>
        finishSetup(payload).pipe(Effect.provideService(SqlClient.SqlClient, sql), Effect.orDie),
      )
      .handle("titlePrompts", () => Effect.succeed(titlePrompts))
      .handle("submission", ({ payload }) => submissions.execute(payload))
      .handle("package", ({ payload }) => packages.execute(payload))
      .handle("attachment", ({ payload }) => attachments.execute(payload))
      .handle("document", ({ payload }) => documents.execute(payload))
      .handle("importPosting", ({ payload }) =>
        importPosting(payload.url, browser.offlinePage).pipe(
          Effect.map((result) => (result === "timeout" ? ("failed" as const) : result)),
        ),
      )
      .handle("preparations", () => Effect.all({ postings: analyses.list, letters: letters.list }))
      .handle("letter", ({ payload }) => letters.execute(payload))
      .handle("analyses", () => analyses.list)
      .handle("analysis", ({ payload }) => analyses.execute(payload))
      .handle("applications", () =>
        listApplications().pipe(
          Effect.provideService(SqlClient.SqlClient, sql),
          Effect.map((rows) => rows.map(present)),
          Effect.orDie,
        ),
      )
      .handle("saveApplication", ({ payload }) =>
        letters.save(payload).pipe(
          Effect.map((row) => (typeof row === "string" ? row : present(row))),
          Effect.orDie,
        ),
      )
      .handle(
        "status",
        Effect.fn("Paperkite.runtimeStatus")(() => Effect.succeed(policy.status)),
      );
  }),
);

export const layer = Layer.unwrap(
  Effect.map(Runtime.Profile, (profile) =>
    profile === undefined
      ? Layer.empty
      : Layer.mergeAll(
          HttpApiBuilder.layer(api).pipe(
            Layer.provide(
              handlers.pipe(
                Layer.provide([
                  RuntimePolicy.layer(profile),
                  Packages.layer,
                  Submissions.layer,
                  Attachments.layer,
                  PostingAnalyses.layer,
                  CoverLetters.layer,
                ]),
              ),
            ),
          ),
          // Unknown API URLs must not fall through to the web app's HTML fallback.
          HttpRouter.add("GET", "/api/*", HttpServerResponse.empty({ status: 404 })),
          HttpRouter.add("GET", "/oauth/*", HttpServerResponse.empty({ status: 404 })),
          HttpRouter.add("GET", "/.well-known/*", HttpServerResponse.empty({ status: 404 })),
        ),
  ),
);
