import { PaperkiteEnvironmentHttpApi } from "@t3tools/contracts/single-server";
import * as Effect from "effect/Effect";
import * as HttpApiClient from "effect/http-api/HttpApiClient";
import { HttpClient } from "effect/http";
export { layerRemoteHttpClient } from "../core/httpClient.ts";

const baseUrl = (url: string) => {
  const base = new URL(url);
  base.pathname = "/";
  base.search = "";
  base.hash = "";
  return base.toString();
};
export const makeHttpApiGroupClient = <
  Group extends keyof typeof PaperkiteEnvironmentHttpApi.groups,
>(
  url: string,
  group: Group,
) =>
  Effect.flatMap(HttpClient.HttpClient, (httpClient) =>
    HttpApiClient.group(PaperkiteEnvironmentHttpApi, { httpClient, group, baseUrl: baseUrl(url) }),
  );
