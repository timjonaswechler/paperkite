import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  createDocumentPreferences,
  createDocuments,
  createImports,
  createTemplateVersions,
} from "@paperkite/core/DocumentStore";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import {
  createApplications,
  createPostingAnalyses,
  listApplications,
  saveApplication,
} from "./Applications.ts";
import { makePostingAnalyses } from "./PostingAnalyses.ts";

const database = NodeSqliteClient.layer({ filename: ":memory:" }).pipe(
  Layer.provide(NodeServices.layer),
);
const setup = Effect.gen(function* () {
  yield* createApplications;
  yield* createPostingAnalyses;
});
const start = (number: number) => ({
  action: "start" as const,
  id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa" + number,
  url: "https://example.org/jobs/" + number,
  draft: {},
});
const proposal = {
  company: "Hafen",
  position: "Engineer",
  contact: "",
  deadline: "",
  posting: "Ad",
};
const { id } = start(1);
const record = {
  ...proposal,
  id,
  revision: 0,
  analysisVersion: 1,
  notes: "",
  status: "draft" as const,
  templates: { cv: null, cover: null },
};

it.effect(
  "keeps a review separate, preserves edits across completion and consumes it atomically with the template selection",
  () =>
    Effect.gen(function* () {
      yield* setup;
      yield* createDocuments;
      yield* createImports;
      yield* createTemplateVersions;
      yield* createDocumentPreferences;
      const finish = yield* Deferred.make<void>();
      const jobs = yield* makePostingAnalyses(() =>
        Deferred.await(finish).pipe(Effect.as(proposal)),
      );
      expect(yield* jobs.execute({ ...start(1), url: "http://localhost/" })).toBe("invalid");
      yield* Effect.scoped(jobs.execute(start(1)));
      expect(yield* jobs.execute({ ...start(2), url: start(1).url })).toBe("duplicate");
      expect(yield* saveApplication(record)).toBe("analysis");
      yield* jobs.execute({ action: "save", id, version: 1, draft: { position: "My role" } });
      yield* Deferred.succeed(finish, undefined);
      yield* jobs.drain;
      expect(yield* listApplications()).toEqual([]);
      expect(yield* jobs.list).toMatchObject([
        { state: "review", company: "Hafen", position: "My role", version: 2 },
      ]);
      expect(yield* jobs.execute({ action: "read", id })).toMatchObject({
        proposal,
        draft: { position: "My role" },
      });
      expect(yield* saveApplication(record)).toBe("analysis");
      const reviewed = { ...record, position: "My role", analysisVersion: 2 };
      expect(
        yield* saveApplication({ ...reviewed, templates: { cv: start(2).id, cover: null } }),
      ).toBe("templates");
      expect(yield* jobs.list).toHaveLength(1);
      expect(yield* saveApplication(reviewed)).toMatchObject({ position: "My role", revision: 1 });
      expect(yield* jobs.list).toEqual([]);
      expect(yield* saveApplication(reviewed)).toBe("analysis");
      expect(yield* listApplications()).toHaveLength(1);
    }).pipe(Effect.provide(database)),
);

it.effect(
  "bounds work across requests, cancels queued and running jobs and rejects stale retries",
  () =>
    Effect.gen(function* () {
      yield* setup;
      const calls: string[] = [];
      const started = yield* Deferred.make<void>();
      const jobs = yield* makePostingAnalyses((url) =>
        Effect.gen(function* () {
          calls.push(url);
          if (calls.length === 2) yield* Deferred.succeed(started, undefined);
          if (calls.length <= 2) return yield* Effect.never;
          return proposal;
        }),
      );
      for (const n of [1, 2, 3, 4]) yield* jobs.execute(start(n));
      yield* Deferred.await(started);
      expect((yield* jobs.list).map((row) => row.state)).toEqual([
        "queued",
        "queued",
        "running",
        "running",
      ]);
      for (const n of [3, 1, 2])
        yield* jobs.execute({ action: "cancel", id: start(n).id, version: 1 });
      yield* jobs.drain;
      expect(calls).toEqual([start(1).url, start(2).url, start(4).url]);
      const retry = { action: "retry" as const, id, version: 2, draft: {} };
      yield* jobs.execute(retry);
      expect(yield* jobs.execute(retry)).toBe("stale");
      yield* jobs.drain;
      expect(yield* jobs.execute({ action: "read", id })).toMatchObject({
        state: "review",
        version: 3,
      });
      expect(yield* jobs.execute({ action: "discard", id, version: 3 })).toBe("discarded");
    }).pipe(Effect.provide(database)),
);

it.effect(
  "interrupts outstanding work on restart without replay and accepts an explicit paste after an unreadable link",
  () =>
    Effect.gen(function* () {
      yield* setup;
      yield* Effect.scoped(
        Effect.gen(function* () {
          const jobs = yield* makePostingAnalyses(() => Effect.never);
          yield* jobs.execute(start(1));
        }),
      );
      const jobs = yield* makePostingAnalyses((_, text) =>
        Effect.succeed(text === "Ad" ? proposal : "unavailable"),
      );
      expect(yield* jobs.list).toMatchObject([{ state: "interrupted" }]);
      yield* jobs.execute({ action: "retry", id, version: 1, draft: {} });
      yield* jobs.drain;
      expect(yield* jobs.list).toMatchObject([{ state: "input" }]);
      yield* jobs.execute({ action: "analyzeText", id, version: 2, draft: { posting: "Ad" } });
      yield* jobs.drain;
      expect(yield* jobs.list).toMatchObject([{ state: "review" }]);
    }).pipe(Effect.provide(database)),
);

it.effect(
  "times out a stalled analysis and permits an explicit retry of the same preparation",
  () =>
    Effect.gen(function* () {
      yield* setup;
      const started = yield* Deferred.make<void>();
      const jobs = yield* makePostingAnalyses(() =>
        Deferred.succeed(started, undefined).pipe(Effect.andThen(Effect.never)),
      );
      yield* jobs.execute(start(1));
      yield* Deferred.await(started);
      yield* TestClock.adjust("4 minutes");
      yield* jobs.drain;
      expect(yield* jobs.list).toMatchObject([{ state: "timeout", version: 1 }]);
      yield* jobs.execute({ action: "retry", id, version: 1, draft: {} });
      expect(yield* jobs.list).toMatchObject([{ id, version: 2 }]);
    }).pipe(Effect.provide(database)),
);
