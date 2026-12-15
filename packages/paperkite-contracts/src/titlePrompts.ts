import * as Schema from "effect/Schema";

const TitleTemplate = Schema.Struct({
  standard: Schema.String,
  custom: Schema.String,
});

export const TitlePrompts = Schema.Struct({
  initial: TitleTemplate,
  regenerate: TitleTemplate,
  fork: TitleTemplate,
  regenerateFork: TitleTemplate,
});
export type TitlePrompts = typeof TitlePrompts.Type;
