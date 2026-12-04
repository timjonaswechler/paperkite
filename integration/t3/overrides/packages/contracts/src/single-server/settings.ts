import * as Schema from "effect/Schema";
import { CloudSpeechModelId } from "../speech.ts";
import { strictStruct } from "./strictStruct.ts";

export * from "../settings.ts";

export const VoiceTranscriptionDestination = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("server") }).pipe(strictStruct),
  Schema.Struct({
    kind: Schema.Literal("cloud"),
    provider: Schema.Literals(["openai", "xai"]),
  }).pipe(strictStruct),
  Schema.Struct({
    kind: Schema.Literal("cloud"),
    provider: Schema.Literal("openrouter"),
    model: CloudSpeechModelId,
  }).pipe(strictStruct),
]);
export type VoiceTranscriptionDestination = typeof VoiceTranscriptionDestination.Type;

export { ClientSettingsPatch as ClientSettingsPatchSchema } from "../settings.ts";
