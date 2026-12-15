import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as SecureRandom from "effect/crypto/SecureRandom";
import type {
  DocumentProposal,
  DocumentRequest,
  DocumentReview,
  DocumentReplacements,
  Snapshot,
} from "@paperkite/contracts/documents";
import { chatDocument, validFields, withDocumentProposal } from "@paperkite/core/Documents";
import { makeStore } from "@paperkite/core/DocumentStore";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import { readApplication } from "./Applications.ts";
import { contextPolicy, decodeReceipt, manageContext } from "./ChatContext.ts";

type Request = Extract<DocumentRequest, { threadId: string }>;
type Target = Pick<Request, "applicationId" | "threadId">;
type Kind = DocumentReview["kind"];
type Entry = {
  generation: number;
  expires: number;
  draft?: Snapshot;
  read?: { token: string; revision: number; templateId: string };
  proposal?: DocumentProposal;
};

const conflict = Effect.fail("conflict" as const);
const invalid = Effect.fail("invalid" as const);
const make = Effect.gen(function* () {
  const random = yield* SecureRandom.SecureRandom;
  const sql = yield* SqlClient.SqlClient;
  const store = yield* makeStore;
  // Drafts and suggestions are transient. Never write them to the application or profile.
  const entries = new Map<string, Entry>();
  const prune = (now: number) => {
    for (const [key, value] of entries) if (value.expires <= now) entries.delete(key);
  };
  yield* Clock.currentTimeMillis.pipe(
    Effect.map(prune),
    Effect.delay("1 minute"),
    Effect.forever,
    Effect.forkScoped,
  );
  const scope = Effect.fn("DocumentReviews.scope")(function* (target: Target) {
    const state = yield* contextPolicy(target);
    const now = yield* Clock.currentTimeMillis;
    prune(now);
    // Initial acceptance and an explicitly queued refresh advance the generation once.
    const generation = state ? state.generation + (state.mode === "next" ? 1 : 0) : 1;
    const key = (kind: Kind) => JSON.stringify([target.applicationId, target.threadId, kind]);
    const get = (kind: Kind) => {
      const item = entries.get(key(kind));
      if (item && (state?.mode === "off" || item.generation !== generation)) {
        entries.delete(key(kind));
        return undefined;
      }
      return item;
    };
    const put = (kind: Kind, item: Omit<Entry, "generation" | "expires">) => {
      const previous = get(kind);
      if (!previous && entries.size >= 128) return false;
      entries.set(key(kind), {
        ...item,
        generation,
        expires: previous?.expires ?? now + 30 * 60_000,
      });
      return true;
    };
    return { get, put, remove: (kind: Kind) => entries.delete(key(kind)), state };
  });
  const granted = Effect.fn("DocumentReviews.granted")(function* (target: Target) {
    const access = yield* scope(target);
    if (access.state?.mode !== "sent" || !access.state.receipt) return yield* invalid;
    const receipt = yield* decodeReceipt(access.state.receipt);
    return { ...access, sources: receipt.sources };
  });
  const document = Effect.fn("DocumentReviews.document")(function* (target: Target, kind: Kind) {
    const access = yield* granted(target);
    const item = access.get(kind);
    const stored = yield* store.snapshot(target.applicationId, kind);
    if (item?.draft) {
      if (item.draft.revision !== (stored?.revision ?? 0)) return yield* conflict;
      return { access, item, doc: item.draft };
    }
    if (!stored || !access.sources[kind] || access.sources[kind] !== stored.revision)
      return yield* conflict;
    return { access, item, doc: chatDocument(stored) };
  });
  const application = Effect.fn("DocumentReviews.application")(
    function* (target: Target) {
      const { sources } = yield* granted(target);
      const record = yield* readApplication("application-" + target.applicationId);
      if (!record || record.revision !== sources.job) return yield* conflict;
      const { company, position, posting, status, deadline, contact, notes, revision } = record;
      return { company, position, posting, status, deadline, contact, notes, revision };
    },
    sql.withTransaction,
    Effect.provideService(SqlClient.SqlClient, sql),
  );
  const read = Effect.fn("DocumentReviews.read")(
    function* (target: Target, kind: Kind) {
      const { access, item, doc } = yield* document(target, kind);
      const token = yield* random.uuidV4();
      const { templateId, revision, fields } = doc;
      if (!access.put(kind, { ...item, read: { token, templateId, revision } }))
        return yield* conflict;
      return {
        token,
        source: item?.draft ? ("draft" as const) : ("saved" as const),
        revision,
        fields,
      };
    },
    sql.withTransaction,
    Effect.provideService(SqlClient.SqlClient, sql),
  );
  const propose = Effect.fn("DocumentReviews.propose")(
    function* (
      target: Target,
      kind: Kind,
      token: string,
      replacements: typeof DocumentReplacements.Type,
    ) {
      const { access, item, doc } = yield* document(target, kind);
      if (
        !item?.read ||
        item.read.token !== token ||
        item.read.revision !== doc.revision ||
        item.read.templateId !== doc.templateId ||
        item.proposal
      )
        return yield* conflict;
      const changes: DocumentProposal["changes"][number][] = [];
      for (const edit of replacements) {
        const field = doc.fields.find((f) => f.key === edit.key);
        const original = field?.entries[edit.index];
        if (!field || original === undefined || original === edit.text) return yield* invalid;
        changes.push({ ...edit, label: field.label, original });
      }
      const proposal = {
        id: yield* random.uuidV4(),
        templateId: doc.templateId,
        revision: doc.revision,
        changes,
      };
      if (!changes.length || !withDocumentProposal(doc, proposal)) return yield* invalid;
      access.put(kind, { ...item, proposal });
      return { pending: true as const };
    },
    sql.withTransaction,
    Effect.provideService(SqlClient.SqlClient, sql),
  );

  const handle = Effect.fn("DocumentReviews.handle")(
    function* (request: Request) {
      if (request.action === "chatContext") {
        const result = yield* manageContext(request);
        const access = yield* scope(request);
        const reviews: DocumentReview[] = [];
        for (const kind of ["cv", "cover"] as const) {
          if (request.mode !== "read") access.remove(kind);
          const item = access.get(kind);
          if (item?.draft || item?.proposal)
            reviews.push({ kind, shared: !!item.draft, proposal: item.proposal ?? null });
        }
        return { ...result, reviews };
      }
      const { kind } = request;
      const access = yield* scope(request);
      const item = access.get(kind);
      if (request.action === "shareDraft") {
        const doc = chatDocument(request.document);
        if (
          access.state?.mode === "off" ||
          !validFields(request.document.fields) ||
          !doc.fields.length ||
          !(yield* readApplication("application-" + request.applicationId))
        )
          return yield* invalid;
        const stored = yield* store.snapshot(request.applicationId, kind);
        if (
          item?.proposal ||
          doc.revision !== (stored?.revision ?? 0) ||
          !access.put(kind, { draft: doc })
        )
          return yield* conflict;
      } else {
        if (request.action === "reviewProposal") {
          if (!item?.proposal || request.id !== item.proposal.id) return yield* conflict;
          if (request.accept) {
            const { doc } = yield* document(request, kind);
            if (!withDocumentProposal(doc, item.proposal)) return yield* conflict;
          }
        }
        access.remove(kind);
      }
      return { type: "saved" as const };
    },
    sql.withTransaction,
    Effect.provideService(SqlClient.SqlClient, sql),
  );
  return { handle, read, propose, application };
});
export class DocumentReviews extends Context.Service<
  DocumentReviews,
  Effect.Success<typeof make>
>()("t3/paperkite/integration/DocumentReviews") {}
export const layer = Layer.effect(DocumentReviews, make).pipe(Layer.provide(NodeCrypto.layer));
