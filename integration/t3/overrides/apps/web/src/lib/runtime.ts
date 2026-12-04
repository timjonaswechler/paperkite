import * as SecureRandom from "effect/crypto/SecureRandom";
import { FetchHttpClient } from "effect/http";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Socket from "effect/socket/Socket";
import * as ClientTracer from "../observability/clientTracer";

export const layer = Layer.mergeAll(
  FetchHttpClient.layer,
  Layer.succeed(FetchHttpClient.RequestInit, { credentials: "omit" }),
  SecureRandom.layerWebCrypto,
  Socket.layerWebSocketConstructorGlobal,
  ClientTracer.layer,
);
export const runtime = ManagedRuntime.make(layer);
