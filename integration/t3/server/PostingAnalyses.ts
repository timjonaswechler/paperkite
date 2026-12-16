import {
  type AnalysisCommand,
  type AnalysisResult,
  PostingAnalysis,
  PostingFields,
  type PostingSummary,
  PostingRequest,
} from "@t3tools/contracts/single-server/applications";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import { ServerBrowser } from "../../preview/ServerBrowser.ts";
import { analyzePostingText, importPosting, postingUrl } from "./JobPosting.ts";

export class PostingAnalyses extends Context.Service<
  PostingAnalyses,
  {
    readonly list: Effect.Effect<readonly PostingSummary[]>;
    readonly execute: (request: AnalysisCommand) => Effect.Effect<AnalysisResult>;
  }
>()("t3/paperkite/integration/PostingAnalyses") {}

type Analyze = (
  url: string,
  text?: string,
) => Effect.Effect<PostingFields | "unavailable" | "failed" | "timeout">;
const validUrlLength = Schema.is(PostingRequest.fields.url);
const json = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const parseDraft = Schema.decodeEffect(Schema.fromJsonString(PostingAnalysis.fields.draft));
const parseProposal = Schema.decodeEffect(Schema.fromJsonString(PostingFields));
type Stored = Omit<PostingSummary, "company" | "position"> & {
  url: string;
  draft: string;
  proposal: string | null;
};

export const makePostingAnalyses = Effect.fn("PostingAnalyses.make")(function* (analyze: Analyze) {
  const sql = yield* SqlClient.SqlClient;
  // Only an explicit user action can spend another model call after a restart.
  yield* sql`UPDATE paperkite_posting_analyses SET state='interrupted' WHERE state IN ('running','queued')`;
  const jobs = yield* FiberMap.make<string, unknown, never>();
  const slots = yield* Semaphore.make(2);
  const commands = yield* Semaphore.make(1);

  // Keep the ad, pasted text and full URL out of the sidebar's polling path.
  const list = sql<PostingSummary>`SELECT id,version,host,state,startedAt,
    COALESCE(json_extract(draft,'$.company'),json_extract(proposal,'$.company'),'') AS company,
    COALESCE(json_extract(draft,'$.position'),json_extract(proposal,'$.position'),'') AS position
    FROM paperkite_posting_analyses ORDER BY rowid DESC`.pipe(Effect.orDie);

  const read = Effect.fn("PostingAnalyses.read")(function* (id: string) {
    const [row] = yield* sql<Stored>`SELECT * FROM paperkite_posting_analyses WHERE id=${id}`;
    if (!row) return "stale" as const;
    const draft = yield* parseDraft(row.draft);
    const proposal = row.proposal === null ? null : yield* parseProposal(row.proposal);
    return {
      ...row,
      draft,
      proposal,
      company: draft.company ?? proposal?.company ?? "",
      position: draft.position ?? proposal?.position ?? "",
    } satisfies PostingAnalysis;
  });

  const run = Effect.fn("PostingAnalyses.run")(function* (id: string, url: string, text?: string) {
    const startedAt = DateTime.formatIso(yield* DateTime.now);
    const [started] =
      yield* sql`UPDATE paperkite_posting_analyses SET state='running',startedAt=${startedAt}
      WHERE id=${id} AND state='queued' RETURNING id`;
    if (!started) return;
    const result = yield* analyze(url, text).pipe(
      Effect.timeout("4 minutes"),
      Effect.orElseSucceed(() => "timeout" as const),
      Effect.catchDefect(() => Effect.succeed("failed" as const)),
    );
    const state =
      typeof result !== "string" ? "review" : result === "unavailable" ? "input" : result;
    const proposal = typeof result === "string" ? null : yield* json(result);
    yield* sql`UPDATE paperkite_posting_analyses SET state=${state},proposal=${proposal}
      WHERE id=${id} AND state='running'`;
  });
  // Jobs belong to the server layer, not the HTTP request. Cancellation joins the
  // old fiber before another command can requeue the same ID.
  const enqueue = (id: string, url: string, text?: string) =>
    FiberMap.run(
      jobs,
      id,
      run(id, url, text).pipe(
        slots.withPermits(1),
        Effect.catch(() =>
          sql`UPDATE paperkite_posting_analyses SET state='failed'
        WHERE id=${id} AND state IN ('queued','running')`.pipe(Effect.orDie),
        ),
        Effect.interruptible,
      ),
    );

  const execute = Effect.fn("PostingAnalyses.execute")(function* (request: AnalysisCommand) {
    const { id } = request;
    if (request.action === "read") return yield* read(id);
    if (request.action === "start") {
      const url = yield* Effect.try({
        try: () => postingUrl(request.url),
        catch: () => "invalid" as const,
      }).pipe(Effect.orElseSucceed(() => null));
      if (!url || !validUrlLength(url.href)) return "invalid" as const;
      const draft = yield* json(request.draft);
      const [created] =
        yield* sql`INSERT INTO paperkite_posting_analyses (id,version,url,host,state,draft)
        SELECT ${id},1,${url.href},${url.hostname},'queued',${draft}
        WHERE NOT EXISTS (SELECT 1 FROM paperkite_applications WHERE id=${id})
        ON CONFLICT DO NOTHING RETURNING id`;
      if (!created) return "duplicate" as const;
      yield* enqueue(id, url.href);
    } else {
      const { version } = request;
      if (request.action === "discard") {
        const [deleted] = yield* sql`DELETE FROM paperkite_posting_analyses
          WHERE id=${id} AND version=${version} AND state NOT IN ('queued','running') RETURNING id`;
        return deleted ? ("discarded" as const) : ("stale" as const);
      }
      if (request.action === "cancel") {
        const [cancelled] =
          yield* sql`UPDATE paperkite_posting_analyses SET state='cancelled',version=version+1
          WHERE id=${id} AND version=${version} AND state IN ('queued','running') RETURNING id`;
        if (!cancelled) return "stale" as const;
        yield* FiberMap.remove(jobs, id);
      } else if ("draft" in request) {
        const draft = yield* json(request.draft);
        if (request.action === "save") {
          const [saved] =
            yield* sql`UPDATE paperkite_posting_analyses SET draft=${draft},version=version+1
            WHERE id=${id} AND version=${version} RETURNING id`;
          if (!saved) return "stale" as const;
        } else {
          const text = request.action === "analyzeText" ? request.draft.posting?.trim() : undefined;
          if (request.action === "analyzeText" && !text) return "invalid" as const;
          const [queued] = yield* sql<{ url: string }>`UPDATE paperkite_posting_analyses
            SET draft=${draft}, state='queued', startedAt=NULL, version=version+1
            WHERE id=${id} AND version=${version} AND state IN ('failed','input','interrupted','cancelled','timeout') RETURNING url`;
          if (!queued) return "stale" as const;
          yield* enqueue(id, queued.url, text);
        }
      }
    }
    return yield* read(id);
  });
  return {
    list,
    execute: (request: AnalysisCommand) =>
      execute(request).pipe(Effect.orDie, Effect.uninterruptible, commands.withPermits(1)),
    drain: FiberMap.awaitEmpty(jobs),
  };
});

export const layer = Layer.effect(
  PostingAnalyses,
  Effect.gen(function* () {
    const browser = yield* ServerBrowser;
    const analyze = (url: string, text?: string) =>
      text ? analyzePostingText(text) : importPosting(url, browser.offlinePage);
    const services = yield* Effect.context<Effect.Services<ReturnType<typeof analyze>>>();
    return yield* makePostingAnalyses((url, text) =>
      analyze(url, text).pipe(Effect.provide(services)),
    );
  }).pipe(Effect.orDie),
);
