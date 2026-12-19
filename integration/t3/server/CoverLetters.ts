import {
  AnalysisSettings,
  Letter,
  type LetterRequest,
  type LetterResult,
  type LetterStatus,
} from "@paperkite/contracts/documents";
import { coverLetterPrompt, coverShape, coverOutput } from "@paperkite/core/CoverPrompt";
import { makeStore } from "@paperkite/core/DocumentStore";
import { entryText, isList, validFields, visibleEntries } from "@paperkite/core/Documents";
import { PROVIDER_SEND_TURN_MAX_INPUT_CHARS } from "@t3tools/contracts";
import type {
  ApplicationInput,
  ApplicationSave,
  ApplicationSaveIssue,
} from "@t3tools/contracts/single-server/applications";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import { createOrConfirmApplication, saveApplication } from "./Applications.ts";
import * as DocumentAnalysis from "./DocumentAnalysis.ts";
import { analyzeText } from "./StructuredAnalysis.ts";
import * as Runtime from "./Runtime.ts";

export class CoverLetters extends Context.Service<
  CoverLetters,
  {
    readonly list: Effect.Effect<readonly LetterStatus[]>;
    readonly execute: (request: LetterRequest) => Effect.Effect<LetterResult>;
    readonly save: (
      request: ApplicationSave,
    ) => Effect.Effect<ApplicationInput | ApplicationSaveIssue>;
  }
>()("t3/paperkite/integration/CoverLetters") {}

const decodeOutput = Schema.decodeEffect(Schema.fromJsonString(coverOutput));
const selection = Schema.decodeEffect(Schema.fromJsonString(AnalysisSettings.fields.selection));
const validBody = Schema.is(Letter.fields.body);
type Generate = (
  model: AnalysisSettings["selection"],
  prompt: string,
) => Effect.Effect<typeof coverOutput.Type, "agent">;

const generate = Effect.fn("CoverLetters.generate")(
  function* (model: AnalysisSettings["selection"], prompt: string) {
    const profile = yield* Runtime.Profile;
    if (profile?.profile !== "native") return yield* Effect.fail("agent" as const);
    if (model)
      return yield* (yield* DocumentAnalysis.DocumentModel).generate(model, prompt, coverOutput);
    return yield* decodeOutput(yield* analyzeText(prompt, coverShape));
  },
  Effect.scoped,
  Effect.mapError(() => "agent" as const),
);

export const makeCoverLetters = Effect.fn("CoverLetters.make")(function* (write: Generate) {
  const sql = yield* SqlClient.SqlClient;
  const store = yield* makeStore;
  const jobs = yield* FiberMap.make<string, unknown, never>();
  const slots = yield* Semaphore.make(2);
  // A crash cannot authorize another paid request. An explicit retry uses the current model.
  yield* sql`UPDATE paperkite_cover_letters SET state='interrupted',revision=revision+1
    WHERE state IN ('queued','running')`;
  const list =
    sql<LetterStatus>`SELECT applicationId,state,revision,startedAt FROM paperkite_cover_letters
    WHERE state!='saved' ORDER BY rowid DESC`.pipe(Effect.orDie);
  const read = Effect.fn("CoverLetters.read")(function* (id: string) {
    const [row] = yield* sql<Letter>`SELECT applicationId,revision,state,body,startedAt
      FROM paperkite_cover_letters WHERE applicationId=${id}`;
    return row ?? ("missing" as const);
  });
  const context = Effect.fn("CoverLetters.context")(function* (id: string, instructions: string) {
    const [app] = yield* sql<Pick<ApplicationInput, "company" | "position" | "posting">>`
      SELECT company,position,posting FROM paperkite_applications WHERE id=${id}`;
    if (!app || !app.posting.trim()) return "posting" as const;
    const profile = yield* store.readProfile();
    const cv = yield* store.snapshot(id, "cv");
    if (cv && !validFields(cv.fields)) return yield* Effect.fail("storage" as const);
    // No example values, hidden entries, notes, addresses or signatures. The saved
    // CV wins even if a section was deliberately emptied in this application.
    const professional = (key: string) => isList(key) || key === "summary";
    const facts = [
      ...profile.fields
        .filter((f) => professional(f.key) && !cv?.fields.some((c) => c.key === f.key))
        .flatMap((f) => f.entries.map(entryText)),
      ...(cv?.fields
        .filter((f) => professional(f.key) || f.key.startsWith("text:"))
        .flatMap(visibleEntries) ?? []),
    ]
      .map((value) => value.trim())
      .filter(Boolean);
    if (!facts.length) return "background" as const;
    const prompt = coverLetterPrompt({ ...app, qualifications: facts }, instructions);
    if (prompt.length > PROVIDER_SEND_TURN_MAX_INPUT_CHARS) return "incomplete" as const;
    return { app, facts, prompt };
  });

  const finish = (id: string, revision: number, state: LetterStatus["state"], body = "") =>
    sql`UPDATE paperkite_cover_letters SET state=${state},body=${body},revision=revision+1
      WHERE applicationId=${id} AND revision=${revision} AND state IN ('queued','running')`;

  const run = Effect.fn("CoverLetters.run")(function* (
    id: string,
    revision: number,
    instructions: string,
  ) {
    const [job] = yield* sql<{ selection: string | null }>`UPDATE paperkite_cover_letters
      SET state='running',startedAt=${DateTime.formatIso(yield* DateTime.now)}
      WHERE applicationId=${id} AND revision=${revision} AND state='queued' RETURNING selection`;
    if (!job) return;
    const input = yield* sql.withTransaction(context(id, instructions));
    if (typeof input === "string") return yield* finish(id, revision, input);
    const model = job.selection ? yield* selection(job.selection) : null;
    const result = yield* write(model, input.prompt).pipe(
      Effect.timeout("120 seconds"),
      Effect.catchTags({ TimeoutError: () => Effect.succeed("timeout" as const) }),
    );
    if (result === "timeout") return yield* finish(id, revision, "timeout");
    const { requirement, qualification } = result;
    const body = result.body.trim();
    if (
      !validBody(body) ||
      !body ||
      !requirement.trim() ||
      !qualification.trim() ||
      !input.app.posting.includes(requirement) ||
      !input.facts.some((f) => f.includes(qualification))
    )
      return yield* finish(id, revision, "incomplete");
    // Never update a printable document here. Require explicit review and transfer.
    yield* sql.withTransaction(
      Effect.gen(function* () {
        const current = yield* context(id, instructions);
        if (typeof current === "string" || current.prompt !== input.prompt)
          return yield* finish(id, revision, "changed");
        yield* finish(id, revision, "review", body);
      }),
    );
  });
  const enqueue = (id: string, revision: number, instructions = "") =>
    FiberMap.run(
      jobs,
      id,
      run(id, revision, instructions).pipe(
        slots.withPermits(1),
        Effect.catchDefect(() => Effect.fail("agent" as const)),
        Effect.catch(() => finish(id, revision, "failed").pipe(Effect.orDie)),
        Effect.interruptible,
      ),
    );
  const save = Effect.fn("CoverLetters.saveApplication")(
    function* (request: ApplicationSave) {
      if (request.revision)
        return yield* saveApplication(request).pipe(
          Effect.provideService(SqlClient.SqlClient, sql),
        );
      // Capture the preferences with the insert. Queued work uses that version even if
      // the settings change before a slot opens. Interrupted work is never replayed.
      const { row, settings } = yield* sql.withTransaction(
        Effect.gen(function* () {
          const { row, created } = yield* createOrConfirmApplication(request).pipe(
            Effect.provideService(SqlClient.SqlClient, sql),
          );
          const settings = created ? yield* store.analysisSettings("cover") : null;
          return { row, settings };
        }),
      );
      if (typeof row !== "string" && settings?.enabled)
        yield* enqueue(row.id, 1, settings.instructions);
      return row;
    },
    Effect.uninterruptible,
    Effect.orDie,
  );
  const execute = Effect.fn("CoverLetters.execute")(
    function* (request: LetterRequest) {
      const id = request.applicationId;
      if (request.action === "read") return yield* read(id);
      const { revision } = request;
      if (request.action === "save") {
        const [saved] =
          revision === 0
            ? yield* sql`INSERT INTO paperkite_cover_letters(applicationId,revision,state,body)
          SELECT ${id},1,'saved',${request.body} WHERE EXISTS(SELECT 1 FROM paperkite_applications WHERE id=${id})
          ON CONFLICT DO NOTHING RETURNING revision`
            : yield* sql`UPDATE paperkite_cover_letters SET body=${request.body},state='saved',revision=revision+1
          WHERE applicationId=${id} AND revision=${revision} RETURNING revision`;
        if (!saved) return "conflict" as const;
        yield* FiberMap.remove(jobs, id);
      } else {
        const [queued] = yield* sql<{
          instructions: string | null;
        }>`UPDATE paperkite_cover_letters SET revision=revision+1,state='queued',startedAt=NULL,
          selection=(SELECT json_extract(settings,'$.selection') FROM paperkite_cover_settings WHERE id=1)
        WHERE applicationId=${id} AND revision=${revision} AND body='' AND state IN
          ('posting','background','incomplete','timeout','failed','interrupted','changed')
          AND EXISTS(SELECT 1 FROM paperkite_cover_settings WHERE id=1 AND json_extract(settings,'$.enabled')=1)
        RETURNING (SELECT json_extract(settings,'$.instructions') FROM paperkite_cover_settings WHERE id=1) AS instructions`;
        if (!queued)
          return (yield* store.analysisSettings("cover")).enabled
            ? ("conflict" as const)
            : ("disabled" as const);
        yield* enqueue(id, revision + 1, queued.instructions ?? "");
      }
      return yield* read(id);
    },
    Effect.uninterruptible,
    Effect.orDie,
  );
  return { list, execute, save, drain: FiberMap.awaitEmpty(jobs) };
});

export const layer = Layer.effect(
  CoverLetters,
  Effect.gen(function* () {
    const services = yield* Effect.context<Effect.Services<ReturnType<typeof generate>>>();
    return yield* makeCoverLetters((model, prompt) =>
      generate(model, prompt).pipe(Effect.provide(services)),
    );
  }).pipe(Effect.orDie),
).pipe(Layer.provide(DocumentAnalysis.layer));
