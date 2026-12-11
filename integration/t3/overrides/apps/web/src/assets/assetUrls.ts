import { useMessages } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import {
  type AssetUrlState as RuntimeAssetUrlState,
  assetUrlStateFromResult,
  blockedAssetUrlState,
  EMPTY_ASSET_URL_ATOM,
  makeRevisionedAssetUrlFamily,
  resolveAssetUrl,
} from "@t3tools/client-runtime/single-server/state/assets";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/single-server/state/runtime";
import type { AssetResource } from "@t3tools/contracts/single-server";
import { AsyncResult } from "effect/reactivity";
import { asset } from "~/state/assets";
import { useFilesystemReadAccess } from "~/state/filesystem";
import { usePreparedConnection } from "~/state/session";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";

export { resolveAssetUrl } from "@t3tools/client-runtime/single-server/state/assets";
export type AssetUrlState = RuntimeAssetUrlState & { readonly waiting?: boolean };
const revisionedAssetUrl = makeRevisionedAssetUrlFamily(asset.createUrl);

/** A changed workspace revision must re-read the bytes and renew the signature. */
export function useAssetUrlState(
  resource: AssetResource | null,
  revision?: string | null,
): AssetUrlState {
  const blocked = blockedAssetUrlState(resource, useFilesystemReadAccess(useMessages()));
  const prepared = usePreparedConnection();
  const result = useAtomValue(
    blocked !== null || resource === null
      ? EMPTY_ASSET_URL_ATOM
      : revision === undefined
        ? asset.createUrl({ resource })
        : revisionedAssetUrl({ resource, revision }),
  );
  if (blocked !== null) return blocked;
  return {
    ...assetUrlStateFromResult(result, prepared._tag === "Some" ? prepared.value.httpUrl : null),
    ...(result.waiting ? { waiting: true } : {}),
  };
}

export function useAssetUrlRefresh(resource: AssetResource | null): () => Promise<string | null> {
  const connection = usePreparedConnection();
  const httpBaseUrl = connection._tag === "Some" ? connection.value.httpUrl : null;
  const refresh = useAtomQueryRunner(asset.createUrl, { reportFailure: false, refresh: true });
  return async () => {
    if (resource === null || httpBaseUrl === null) return null;
    const result = await refresh({ resource });
    if (result._tag === "Failure") throw squashAtomCommandFailure(result);
    return resolveAssetUrl(httpBaseUrl, result.value.relativeUrl);
  };
}

export function useAssetUrls(
  resources: ReadonlyArray<AssetResource>,
): ReadonlyArray<string | null> {
  const prepared = usePreparedConnection();
  const { canReadFiles } = useFilesystemReadAccess();
  const allowedResources = canReadFiles
    ? resources
    : resources.filter((resource) => !isFileResource(resource));
  const results = useAtomValue(asset.createUrls({ resources: allowedResources }));
  if (prepared._tag === "None") return resources.map(() => null);
  const urls: Array<string | null> = [];
  let resultIndex = 0;
  for (const resource of resources) {
    if (!canReadFiles && isFileResource(resource)) {
      urls.push(null);
      continue;
    }
    const result = results[resultIndex++];
    urls.push(
      result && AsyncResult.isSuccess(result)
        ? resolveAssetUrl(prepared.value.httpUrl, result.value.relativeUrl)
        : null,
    );
  }
  return urls;
}

function isFileResource(resource: AssetResource): boolean {
  return (
    resource._tag === "workspace-file" ||
    resource._tag === "media-file" ||
    resource._tag === "draft-workspace-file" ||
    (resource._tag === "native-app-icon" && resource.app._tag === "app-path")
  );
}
