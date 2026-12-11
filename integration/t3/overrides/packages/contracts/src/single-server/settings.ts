import * as Schema from "effect/Schema";
import { CloudSpeechModelId } from "../speech.ts";
import * as Native from "../settings.ts";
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

const retiredDeviceSettings = [
  "enableAgentDeviceAccess",
  "enableDeviceSupport",
  "deviceOnboardingCompleted",
  "deviceHosts",
  "easDeviceHosts",
  "simlockDeviceHosts",
  "simlockDeviceHostsEnabled",
] as const;

// Validate at the wire boundary, before settings or secret services acquire resources.
export const ClientServerSettingsPatch = Native.ClientServerSettingsPatch.check(
  Schema.makeFilter(
    (patch) =>
      !retiredDeviceSettings.some((key) => Object.hasOwn(patch, key)) &&
      !Object.values(patch.projectSettingsOverrides ?? {}).some(
        (overrides) =>
          overrides !== null && retiredDeviceSettings.some((key) => Object.hasOwn(overrides, key)),
      ),
    { message: "Managed device and host settings are not supported." },
  ),
);
