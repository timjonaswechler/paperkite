import { makeVoiceApi } from "../core/voiceInput.ts";
import type { RemoteEnvironmentRequestError } from "../rpc/http.ts";

import * as Effect from "effect/Effect";
import * as ManagedRelay from "../relay/managedRelay.ts";
import * as RemoteAuthorization from "../authorization/service.ts";
import * as Redacted from "effect/Redacted";

import { SPEECH_STREAM_PATH } from "@t3tools/contracts";

import type { PreparedConnection } from "../connection/model.ts";
import {
  makeEnvironmentHttpApiGroupClient,
  makeEnvironmentHttpApiUrlBuilder,
} from "../rpc/http.ts";
import { executeAuthenticatedEnvironmentHttpRequest } from "../state/environmentHttpAuth.ts";

type EnvironmentApiClient<G extends "voice" | "auth"> = Effect.Success<
  ReturnType<typeof makeEnvironmentHttpApiGroupClient<G>>
>;

const request = Effect.fn("clientRuntime.voiceInput.environmentRequest")(function* <
  A,
  E,
  G extends "voice" | "auth",
>(input: {
  readonly group: G;
  readonly prepared: PreparedConnection;
  readonly method: "GET" | "POST" | "DELETE";
  readonly timeoutMs?: number;
  readonly canSend?: () => boolean;
  readonly path: (urls: ReturnType<typeof makeEnvironmentHttpApiUrlBuilder>[G]) => string;
  readonly run: (input: {
    readonly client: EnvironmentApiClient<G>;
    readonly headers: { readonly authorization?: string; readonly dpop?: string };
  }) => Effect.Effect<A, E>;
}) {
  const signer = yield* Effect.serviceOption(ManagedRelay.ManagedRelayDpopSigner);
  const remoteAuthorization = yield* Effect.serviceOption(
    RemoteAuthorization.RemoteEnvironmentAuthorization,
  );
  return yield* executeAuthenticatedEnvironmentHttpRequest({
    signer,
    remoteAuthorization,
    group: input.group,
    prepared: input.prepared,
    method: input.method,
    url: input.path,
    timeoutMs: input.timeoutMs ?? 30_000,
    // Audio and credentials never follow a redirect to another host.
    requestInit: { redirect: "error" },
    request: (args) =>
      Effect.suspend(() => (input.canSend?.() === false ? Effect.interrupt : input.run(args))),
  });
});

const getStreamUrl = (prepared: PreparedConnection) => {
  if (prepared.httpAuthorization === null) {
    const url = new URL(SPEECH_STREAM_PATH, prepared.httpBaseUrl);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return Effect.succeed(url.toString());
  }
  let endpoint = prepared.httpBaseUrl;
  return request({
    group: "auth",
    prepared,
    method: "POST",
    path: (urls) => {
      endpoint = urls.webSocketTicketFor({ params: { use: "media" } });
      return endpoint;
    },
    run: ({ client, headers }) => client.webSocketTicketFor({ headers, params: { use: "media" } }),
  }).pipe(
    Effect.map(({ ticket }) => {
      const url = new URL(SPEECH_STREAM_PATH, endpoint);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("wsTicket", Redacted.value(ticket));
      return url.toString();
    }),
  );
};

const nativeVoiceApi = makeVoiceApi<PreparedConnection, RemoteEnvironmentRequestError>(
  (input) => request(input),
  getStreamUrl,
);

/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const getEnvironmentSpeechStatus = nativeVoiceApi.getEnvironmentSpeechStatus;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const getEnvironmentSpeechStreamUrl = nativeVoiceApi.getEnvironmentSpeechStreamUrl;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const getEnvironmentSpeechModels = nativeVoiceApi.getEnvironmentSpeechModels;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const downloadEnvironmentSpeechModel = nativeVoiceApi.downloadEnvironmentSpeechModel;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const selectEnvironmentSpeechModel = nativeVoiceApi.selectEnvironmentSpeechModel;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const getSpeechModelDownloadOutcome = nativeVoiceApi.getSpeechModelDownloadOutcome;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const installEnvironmentSpeechModel = nativeVoiceApi.installEnvironmentSpeechModel;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const cancelEnvironmentSpeechModelDownload =
  nativeVoiceApi.cancelEnvironmentSpeechModelDownload;

/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const getCloudSpeechKeys = nativeVoiceApi.getCloudSpeechKeys;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const getCloudSpeechModels = nativeVoiceApi.getCloudSpeechModels;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const requireCloudSpeechKey = nativeVoiceApi.requireCloudSpeechKey;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const setCloudSpeechKey = nativeVoiceApi.setCloudSpeechKey;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const transcribeCloudPcm = nativeVoiceApi.transcribeCloudPcm;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const transcribeEnvironmentPcm = nativeVoiceApi.transcribeEnvironmentPcm;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const postProcessEnvironmentTranscript = nativeVoiceApi.postProcessEnvironmentTranscript;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const updateEnvironmentSpeechAcceleration =
  nativeVoiceApi.updateEnvironmentSpeechAcceleration;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const updateEnvironmentSpeechModelUnloadTimeout =
  nativeVoiceApi.updateEnvironmentSpeechModelUnloadTimeout;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const linkEnvironmentSpeechModels = nativeVoiceApi.linkEnvironmentSpeechModels;
/** @public Original native voice SDK API; Product uses the separate ID-free binding. */
export const removeEnvironmentSpeechModel = nativeVoiceApi.removeEnvironmentSpeechModel;
