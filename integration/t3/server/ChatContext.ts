import { chatPrompt } from "@paperkite/core/ApplicationPrompts";
import { ContextReceipt, type DocumentRequest } from "@paperkite/contracts/documents";
import { isList, validFields } from "@paperkite/core/Documents";
import { makeStore } from "@paperkite/core/DocumentStore";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import { applicationContext, readApplication } from "./Applications.ts";

export const createChatContext = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`CREATE TABLE paperkite_chat_context (
 applicationId TEXT NOT NULL,threadId TEXT NOT NULL,mode TEXT NOT NULL,receipt TEXT, generation INTEGER NOT NULL,
 PRIMARY KEY(applicationId,threadId))`;
});

type Request = Extract<DocumentRequest, { action: "chatContext" }>;
type Target = Pick<Request, "applicationId" | "threadId">;
type State = { mode: "off" | "next" | "sent"; receipt: string | null; generation: number };
const encodeFacts = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
const encodeReceipt = Schema.encodeEffect(Schema.fromJsonString(ContextReceipt));
export const decodeReceipt = Schema.decodeUnknownEffect(Schema.fromJsonString(ContextReceipt));
export const contextPolicy = Effect.fn("ChatContext.policy")(function* ({
  applicationId,
  threadId,
}: Target) {
  const sql = yield* SqlClient.SqlClient;
  const [row] =
    yield* sql<State>`SELECT mode,receipt,generation FROM paperkite_chat_context WHERE applicationId=${applicationId} AND threadId=${threadId}`;
  return row;
});

const sources = Effect.fn("ChatContext.sources")(function* (applicationId: string) {
  const record = yield* readApplication("application-" + applicationId);
  if (!record) return yield* Effect.fail("invalid" as const);
  const store = yield* makeStore;
  const profile = yield* store.readProfile();
  const cv = yield* store.snapshot(applicationId, "cv");
  const cover = yield* store.snapshot(applicationId, "cover");
  if ((cv && !validFields(cv.fields)) || (cover && !validFields(cover.fields)))
    return yield* Effect.fail("storage" as const);
  const professional = ({ key }: { key: string }) => isList(key) || key === "summary";
  const allowed = (f: { key: string }) => professional(f) || f.key.startsWith("text:");
  const facts = profile.fields
    .filter(professional)
    .filter((f) =>
      f.entries.some((e) => (typeof e === "string" ? e.trim() : e.text.trim() || e.note.trim())),
    );
  const fields = (doc: typeof cv) =>
    doc?.fields.filter(allowed).filter((f) => f.entries.some((e) => e.trim())) ?? [];
  const savedCV = fields(cv),
    savedCover = fields(cover);
  return {
    record,
    facts,
    savedCV,
    savedCover,
    current: {
      job: record.revision,
      posting: !!record.posting.trim(),
      profile: facts.length ? profile.revision : 0,
      cv: savedCV.length && cv ? cv.revision : 0,
      cover: savedCover.length && cover ? cover.revision : 0,
    },
  };
});

export const manageContext = Effect.fn("ChatContext.manage")(function* (request: Request) {
  const sql = yield* SqlClient.SqlClient;
  const { applicationId, threadId, mode } = request;
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      if (mode !== "read") {
        if (!(yield* readApplication("application-" + applicationId)))
          return yield* Effect.fail("invalid" as const);
        if (mode === "cancel")
          yield* sql`UPDATE paperkite_chat_context SET mode='sent',generation=generation+1 WHERE applicationId=${applicationId} AND threadId=${threadId} AND receipt IS NOT NULL AND mode='next'`;
        else
          yield* sql`INSERT INTO paperkite_chat_context VALUES(${applicationId},${threadId},${mode},NULL,1) ON CONFLICT(applicationId,threadId) DO UPDATE SET mode=excluded.mode,generation=generation+1`;
      }
      const state = yield* contextPolicy(request);
      const receipt = state?.receipt ? yield* decodeReceipt(state.receipt) : null;
      const { current } = yield* sources(applicationId);
      return { type: "chatContext", mode: state?.mode ?? "initial", receipt, current } as const;
    }),
  );
});

export const prepareContext = Effect.fn("ChatContext.prepare")(function* (
  target: Target,
  first: boolean,
) {
  const sql = yield* SqlClient.SqlClient;
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      const state = yield* contextPolicy(target);
      if (state ? state.mode !== "next" : !first) return null;
      const { record, current, facts, savedCV, savedCover } = yield* sources(target.applicationId);
      const text = chatPrompt(
        applicationContext(record),
        yield* encodeFacts({
          profile: facts,
          savedCV,
          savedCover,
        }),
      );
      return { target, text, current, generation: state?.generation ?? 0 };
    }),
  );
});
type Delivery = NonNullable<Effect.Success<ReturnType<typeof prepareContext>>>;
export const stillEnabled = Effect.fn("ChatContext.stillEnabled")(function* (delivery: Delivery) {
  const state = yield* contextPolicy(delivery.target);
  return state
    ? state.mode === "next" && state.generation === delivery.generation
    : delivery.generation === 0;
});
export const acceptedContext = Effect.fn("ChatContext.accepted")(function* (delivery: Delivery) {
  const sql = yield* SqlClient.SqlClient;
  const { applicationId, threadId } = delivery.target;
  const receipt = yield* encodeReceipt({
    sources: delivery.current,
    sentAt: yield* Clock.currentTimeMillis,
  });
  yield* sql`INSERT INTO paperkite_chat_context VALUES(${applicationId},${threadId},'sent',${receipt},1)
 ON CONFLICT(applicationId,threadId) DO UPDATE SET receipt=excluded.receipt,mode=CASE WHEN generation=${delivery.generation} THEN 'sent' ELSE mode END,generation=generation+1`;
});
