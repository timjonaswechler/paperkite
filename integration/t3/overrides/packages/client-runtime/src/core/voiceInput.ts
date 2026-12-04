import { encodeSpeechPcmRequest } from "@t3tools/shared/speech";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { CloudSpeechError } from "@t3tools/contracts";
import type {
  CloudSpeechModelId,
  CloudSpeechProvider,
  EnvironmentSpeechModelDownload,
  SettingsSecretValue,
  SpeechAcceleration,
  SpeechModelUnloadTimeout,
  SpeechTranscriptionOptions,
  SpeechPostProcessingOptions,
} from "@t3tools/contracts";

import type { HttpClient } from "effect/http";
import type {
  makeEnvironmentHttpApiGroupClient,
  makeEnvironmentHttpApiUrlBuilder,
} from "../rpc/http.ts";
import { VoiceTranscriptionError } from "../voice-input/transcription.ts";
type VoiceClient = Effect.Success<ReturnType<typeof makeEnvironmentHttpApiGroupClient<"voice">>>;
type VoiceUrls = ReturnType<typeof makeEnvironmentHttpApiUrlBuilder>["voice"];
export interface VoiceRequest<Prepared, Failure> {
  <A, E>(input: {
    readonly group: "voice";
    readonly prepared: Prepared;
    readonly method: "GET" | "POST" | "DELETE";
    readonly timeoutMs?: number;
    readonly canSend?: () => boolean;
    readonly path: (urls: VoiceUrls) => string;
    readonly run: (input: {
      readonly client: VoiceClient;
      readonly headers: { readonly authorization?: string; readonly dpop?: string };
    }) => Effect.Effect<A, E>;
  }): Effect.Effect<A, E | Failure, HttpClient.HttpClient>;
}
const INFERENCE_OR_DOWNLOAD_TIMEOUT_MS = 30 * 60_000;
const isCloudSpeechError = Schema.is(CloudSpeechError);
export function makeVoiceApi<Prepared, Failure>(
  request: VoiceRequest<Prepared, Failure>,
  getStreamUrl: (prepared: Prepared) => Effect.Effect<string, Failure, HttpClient.HttpClient>,
) {
  const getEnvironmentSpeechStatus = (prepared: Prepared) =>
    request({
      group: "voice",
      prepared,
      method: "GET",
      path: (urls) => urls.status(),
      run: ({ client, headers }) => client.status({ headers }),
    });

  const getCloudSpeechKeys = (prepared: Prepared) =>
    request({
      group: "voice",
      prepared,
      method: "GET",
      path: (urls) => urls.cloudKeys(),
      run: ({ client, headers }) => client.cloudKeys({ headers }),
    });

  const getCloudSpeechModels = (prepared: Prepared) =>
    request({
      group: "voice",
      prepared,
      method: "GET",
      path: (urls) => urls.cloudModels(),
      run: ({ client, headers }) => client.cloudModels({ headers }),
    });

  const requireCloudSpeechKey = (prepared: Prepared, provider: CloudSpeechProvider) =>
    getCloudSpeechKeys(prepared).pipe(
      Effect.flatMap((keys) =>
        keys[provider]
          ? Effect.void
          : Effect.fail(
              new VoiceTranscriptionError({
                code: "unavailable",
                message: new CloudSpeechError({ provider, reason: "missing-key" }).message,
              }),
            ),
      ),
    );

  const setCloudSpeechKey = (
    prepared: Prepared,
    provider: CloudSpeechProvider,
    key: SettingsSecretValue | null,
  ) =>
    request({
      group: "voice",
      prepared,
      method: "POST",
      path: (urls) => urls.setCloudKey({ params: { provider } }),
      run: ({ client, headers }) =>
        client.setCloudKey({
          headers,
          params: { provider },
          payload: { key: typeof key === "string" ? Redacted.make(key) : key },
        }),
    });

  const transcribeCloudPcm = (
    prepared: Prepared,
    provider: CloudSpeechProvider,
    pcm: Uint8Array,
    options: SpeechTranscriptionOptions,
    canSend: () => boolean,
    model?: CloudSpeechModelId,
  ) => {
    const query = model === undefined ? {} : { model };
    return request({
      group: "voice",
      prepared,
      method: "POST",
      canSend,
      timeoutMs: 130_000,
      path: (urls) => urls.transcribeCloud({ params: { provider }, query }),
      run: ({ client, headers }) =>
        client.transcribeCloud({
          headers,
          params: { provider },
          query,
          payload: encodeSpeechPcmRequest(pcm, options),
        }),
    }).pipe(
      Effect.mapError((error) =>
        typeof error === "object" &&
        error !== null &&
        "cause" in error &&
        isCloudSpeechError(error.cause)
          ? new VoiceTranscriptionError({
              code: "transcription-failed",
              message: error.cause.message,
            })
          : error,
      ),
    );
  };

  const getEnvironmentSpeechStreamUrl = getStreamUrl;

  const getEnvironmentSpeechModels = (prepared: Prepared, includeBenchmarks = false) => {
    const query = includeBenchmarks ? { benchmarks: "1" as const } : {};
    return request({
      group: "voice",
      prepared,
      method: "GET",
      path: (urls) => urls.models({ query }),
      run: ({ client, headers }) => client.models({ headers, query }),
    });
  };

  const downloadEnvironmentSpeechModel = (prepared: Prepared, modelId: string) =>
    request({
      group: "voice",
      prepared,
      method: "POST",
      path: (urls) => urls.downloadModel(),
      timeoutMs: INFERENCE_OR_DOWNLOAD_TIMEOUT_MS,
      run: ({ client, headers }) => client.downloadModel({ headers, payload: { modelId } }),
    });

  const selectEnvironmentSpeechModel = (prepared: Prepared, modelId: string) =>
    request({
      group: "voice",
      prepared,
      method: "POST",
      path: (urls) => urls.selectModel(),
      run: ({ client, headers }) => client.selectModel({ headers, payload: { modelId } }),
    });

  function getSpeechModelDownloadOutcome(
    download: EnvironmentSpeechModelDownload,
    modelId: string,
  ) {
    if (download.cancelled) return "incomplete";
    const model = download.models.find(({ id }) => id === modelId);
    if (model?.state !== "installed") return "incomplete";
    return model.active ? "already-selected" : "needs-selection";
  }

  /** Downloads a model and makes it the environment's transcription model on completion. */
  const installEnvironmentSpeechModel = Effect.fn(
    "clientRuntime.voiceInput.installEnvironmentSpeechModel",
  )(function* (prepared: Prepared, modelId: string) {
    const downloaded = yield* downloadEnvironmentSpeechModel(prepared, modelId);
    if (getSpeechModelDownloadOutcome(downloaded, modelId) !== "needs-selection") return downloaded;
    return yield* selectEnvironmentSpeechModel(prepared, modelId);
  });

  const cancelEnvironmentSpeechModelDownload = (prepared: Prepared, modelId: string) =>
    request({
      group: "voice",
      prepared,
      method: "POST",
      path: (urls) => urls.cancelModelDownload(),
      run: ({ client, headers }) => client.cancelModelDownload({ headers, payload: { modelId } }),
    });

  const transcribeEnvironmentPcm = (
    prepared: Prepared,
    pcm: Uint8Array,
    options: SpeechTranscriptionOptions,
    canSend: () => boolean,
  ) =>
    request({
      group: "voice",
      prepared,
      method: "POST",
      path: (urls) => urls.transcribe(),
      canSend,
      timeoutMs: INFERENCE_OR_DOWNLOAD_TIMEOUT_MS,
      run: ({ client, headers }) =>
        client.transcribe({
          headers,
          payload: encodeSpeechPcmRequest(pcm, options),
        }),
    });

  /** Sends the transcript and draft context to a provider on `prepared`; a separate opt-in. */
  const postProcessEnvironmentTranscript = (
    prepared: Prepared,
    transcript: string,
    draft: {
      readonly text: string;
      readonly selection: { readonly start: number; readonly end: number };
    },
    options: SpeechPostProcessingOptions,
    canSend: () => boolean,
  ) =>
    request({
      group: "voice",
      prepared,
      method: "POST",
      path: (urls) => urls.postProcess(),
      canSend,
      timeoutMs: INFERENCE_OR_DOWNLOAD_TIMEOUT_MS,
      run: ({ client, headers }) =>
        client.postProcess({ headers, payload: { transcript, draft, options } }),
    });

  const updateEnvironmentSpeechAcceleration = (
    prepared: Prepared,
    acceleration: SpeechAcceleration,
  ) =>
    request({
      group: "voice",
      prepared,
      method: "POST",
      path: (urls) => urls.updateAcceleration(),
      run: ({ client, headers }) =>
        client.updateAcceleration({ headers, payload: { acceleration } }),
    });

  const updateEnvironmentSpeechModelUnloadTimeout = (
    prepared: Prepared,
    timeout: SpeechModelUnloadTimeout,
  ) =>
    request({
      group: "voice",
      prepared,
      method: "POST",
      path: (urls) => urls.updateModelUnloadTimeout(),
      run: ({ client, headers }) =>
        client.updateModelUnloadTimeout({ headers, payload: { timeout } }),
    });

  const linkEnvironmentSpeechModels = (prepared: Prepared, path: string) =>
    request({
      group: "voice",
      prepared,
      method: "POST",
      path: (urls) => urls.linkModels(),
      // Hashing several multi-gigabyte files takes longer than an ordinary request.
      timeoutMs: INFERENCE_OR_DOWNLOAD_TIMEOUT_MS,
      run: ({ client, headers }) => client.linkModels({ headers, payload: { path } }),
    });

  const removeEnvironmentSpeechModel = (prepared: Prepared, modelId: string) =>
    request({
      group: "voice",
      prepared,
      method: "POST",
      path: (urls) => urls.removeModel(),
      run: ({ client, headers }) => client.removeModel({ headers, payload: { modelId } }),
    });

  return {
    getEnvironmentSpeechStatus,
    getCloudSpeechKeys,
    getCloudSpeechModels,
    requireCloudSpeechKey,
    setCloudSpeechKey,
    transcribeCloudPcm,
    getEnvironmentSpeechStreamUrl,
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
  };
}
