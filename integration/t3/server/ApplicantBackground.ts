import { backgroundPrompt } from "@paperkite/core/ApplicationPrompts";
import { isList, validFields } from "@paperkite/core/Documents";
import { makeStore } from "@paperkite/core/DocumentStore";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

// Read the two saved sources together. An empty profile is a valid update, a
// missing or corrupt profile must never fall back to a previously sent one.
export const readApplicantBackground = Effect.fn("Applications.background")(function* (
  applicationId: string,
) {
  const store = yield* makeStore;
  const sql = yield* SqlClient.SqlClient;
  const [profile, cv] = yield* sql.withTransaction(
    Effect.all([store.readProfile(), store.snapshot(applicationId, "cv")]),
  );
  if (cv && !validFields(cv.fields)) return yield* Effect.fail("storage" as const);
  if (!profile.revision && !cv && !profile.fields.length) return "";
  const professional = ({ key }: { key: string }) => isList(key) || key === "summary";
  return backgroundPrompt(
    yield* encode({
      profile: profile.fields.filter(professional),
      savedCV:
        cv?.fields.filter((field) => professional(field) || field.key.startsWith("text:")) ?? [],
    }),
  );
});
