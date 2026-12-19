import * as Schema from "effect/Schema";

export const SetupChoice = Schema.Struct({
  decision: Schema.Literals(["skipped", "completed"]),
});
export type SetupChoice = typeof SetupChoice.Type;

// Progress is a view of the existing records. No profile contents, files or model options.
export const SetupStatus = Schema.Struct({
  state: Schema.Literals(["fresh", "started", "skipped", "completed", "existing"]),
  profile: Schema.Boolean,
  signature: Schema.Boolean,
  cv: Schema.Boolean,
  cover: Schema.Boolean,
  pendingImport: Schema.Boolean,
  preparing: Schema.Boolean,
});
export type SetupStatus = typeof SetupStatus.Type;
