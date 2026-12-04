import { SPEECH_STREAM_PATH } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { FetchHttpClient } from "effect/http";
import { makeVoiceApi, type VoiceRequest } from "../core/voiceInput.ts";
import type { PreparedConnection } from "./model.ts";
import { makeHttpApiGroupClient } from "./http.ts";
export * from "../voice-input/controller.ts";
export * from "../voice-input/transcription.ts";
export { openSpeechStream } from "../voice-input/stream.ts";

export class ServerVoiceRequestError extends Schema.TaggedError<ServerVoiceRequestError>()(
  "ServerVoiceRequestError",
  { message: Schema.String, cause: Schema.Defect() },
) {}
const request: VoiceRequest<PreparedConnection, ServerVoiceRequestError> = Effect.fn(
  "ServerVoice.request",
)((input) =>
  Effect.gen(function* () {
    const client = yield* makeHttpApiGroupClient(input.prepared.httpUrl, "voice");
    return yield* Effect.suspend(() =>
      input.canSend?.() === false ? Effect.interrupt : input.run({ client, headers: {} }),
    ).pipe(
      // Audio and keys must never follow a redirect to another host.
      Effect.provideService(FetchHttpClient.RequestInit, {
        redirect: "error",
        credentials: "omit",
      }),
    );
  }).pipe(
    Effect.timeout(input.timeoutMs ?? 30_000),
    Effect.mapError(
      (cause) =>
        new ServerVoiceRequestError({
          message: cause instanceof Error ? cause.message : "Server voice request failed.",
          cause,
        }),
    ),
  ),
);
const getStreamUrl = (prepared: PreparedConnection) =>
  Effect.sync(() => {
    const url = new URL(SPEECH_STREAM_PATH, prepared.httpUrl);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return url.toString();
  });
export const {
  getEnvironmentSpeechStatus,
  getCloudSpeechKeys,
  getCloudSpeechModels,
  requireCloudSpeechKey,
  setCloudSpeechKey,
  transcribeCloudPcm,
  getEnvironmentSpeechModels,
  downloadEnvironmentSpeechModel,
  selectEnvironmentSpeechModel,
  getSpeechModelDownloadOutcome,
  installEnvironmentSpeechModel,
  cancelEnvironmentSpeechModelDownload,
  transcribeEnvironmentPcm,
  postProcessEnvironmentTranscript,
  updateEnvironmentSpeechAcceleration,
  updateEnvironmentSpeechModelUnloadTimeout,
  linkEnvironmentSpeechModels,
  removeEnvironmentSpeechModel,
} = makeVoiceApi(request, getStreamUrl);
export const getEnvironmentSpeechStreamUrl = getStreamUrl;
