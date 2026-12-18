import { expect, it } from "@effect/vitest";
import { makeStore } from "@paperkite/core/DocumentStore";
import { finishSetup, readSetup } from "@paperkite/core/Setup";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlitePersistence from "../../persistence/ProductSqlite.ts";
import { saveApplication } from "./Applications.ts";

const initial = {
  state: "fresh",
  profile: false,
  signature: false,
  cv: false,
  cover: false,
  pendingImport: false,
  preparing: false,
};
const id = "af041b6e-43aa-4666-96d2-a88997dff150";

it.effect("only persists an explicit installation decision and never regresses a completion", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    expect(yield* readSetup()).toEqual(initial);
    expect(yield* sql`SELECT * FROM paperkite_setup`).toEqual([]);
    const skipped = { decision: "skipped" } as const;
    expect(yield* finishSetup(skipped)).toEqual({ ...initial, state: "skipped" });
    expect(yield* finishSetup(skipped)).toEqual(yield* readSetup());
    expect(yield* finishSetup({ decision: "completed" })).toEqual({
      ...initial,
      state: "completed",
    });
    expect(yield* finishSetup(skipped)).toEqual({ ...initial, state: "completed" });
    expect(yield* sql`SELECT * FROM paperkite_setup`).toEqual([{ id: 1, decision: "completed" }]);
    expect(yield* sql`SELECT * FROM paperkite_applications`).toEqual([]);
    expect(yield* sql`SELECT * FROM paperkite_cover_letters`).toEqual([]);
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect(
  "derives setup progress from current records without copying profile data or changing document preferences",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const store = yield* makeStore;
      const fields = [
        { key: "name", label: "Name", entries: ["Example Name"] },
        { key: "signature", label: "Signature", entries: [""], signature: "Example" },
      ];
      yield* store.saveProfile({ revision: 0, fields });
      const started = { ...initial, state: "started", profile: true, signature: true };
      expect(yield* readSetup()).toEqual(started);
      yield* sql`INSERT INTO paperkite_imports(id,kind,revision,draft) VALUES (${id},'cover',1,'{}')`;
      expect(yield* readSetup()).toEqual({ ...started, pendingImport: true });
      yield* sql`DELETE FROM paperkite_imports WHERE id=${id}`;
      yield* sql`INSERT INTO paperkite_originals VALUES (${id},'tex','sample')`;
      yield* sql`INSERT INTO paperkite_templates (id,kind,name,mappings) VALUES (${id},'cv','Sample','[]')`;
      expect(yield* readSetup()).toEqual(started);
      yield* store.selectTemplate("cv", id, null);
      expect(yield* readSetup()).toEqual({ ...started, cv: true });
      const settings = yield* store.saveAnalysisSettings(
        { enabled: true, revision: 0, selection: null, instructions: "Local example" },
        "cover",
      );
      yield* finishSetup({ decision: "completed" });
      expect(yield* store.analysisSettings("cover")).toEqual(settings);
      yield* store.selectTemplate("cv", null, id);
      yield* store.saveProfile({ revision: 1, fields: [] });
      expect(yield* readSetup()).toEqual({ ...initial, state: "completed" });
      expect(yield* sql`SELECT * FROM paperkite_setup`).toEqual([{ id: 1, decision: "completed" }]);
      expect(yield* sql`SELECT data FROM paperkite_originals`).toEqual([{ data: "sample" }]);
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect(
  "recognizes partial addresses and structured CV entries without counting blank fields or signatures",
  () =>
    Effect.gen(function* () {
      const store = yield* makeStore;
      const fields = [
        { key: "signature", label: "Signature", entries: [""], signature: "Example" },
        { key: "name", label: "Name", entries: [" "] },
      ];
      yield* store.saveProfile({ revision: 0, fields });
      const started = { ...initial, state: "started", signature: true };
      expect(yield* readSetup()).toEqual(started);
      yield* store.saveProfile({
        revision: 1,
        fields: [...fields, { key: "addressExtra", label: "Extra", entries: ["EG"] }],
      });
      expect(yield* readSetup()).toEqual({ ...started, profile: true });
      yield* store.saveProfile({
        revision: 2,
        fields: [
          { key: "experience", label: "Roles", entries: [{ id, text: "Studio", note: "Private" }] },
        ],
      });
      expect(yield* readSetup()).toEqual({ ...initial, state: "started", profile: true });
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect(
  "recognizes an existing application independently of chat, browser and a previous setup marker",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`INSERT INTO paperkite_posting_analyses(id,version,url,host,state,draft)
      VALUES(${id},1,'https://example.org','example.org','review','{}')`;
      expect(yield* readSetup()).toEqual({ ...initial, state: "started", preparing: true });
      const saved = yield* saveApplication({
        id,
        revision: 0,
        status: "draft",
        company: "Studio Anker",
        position: "UX Design",
        contact: "",
        posting: "",
        notes: "",
        deadline: "",
        templates: { cv: null, cover: null },
        analysisVersion: 1,
      });
      expect(saved).toMatchObject({ revision: 1 });
      expect(yield* readSetup()).toEqual({ ...initial, state: "existing" });
      expect(yield* finishSetup({ decision: "skipped" })).toEqual({
        ...initial,
        state: "existing",
      });
      expect(yield* sql`SELECT * FROM paperkite_setup`).toEqual([]);
      expect(yield* sql`SELECT * FROM paperkite_applications`).toEqual([saved]);
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);
