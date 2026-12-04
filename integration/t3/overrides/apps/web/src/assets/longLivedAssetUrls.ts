import { useMessages } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import {
  type AssetUrlState,
  assetUrlStateFromResult,
  blockedAssetUrlState,
  EMPTY_ASSET_URL_ATOM,
  makeLongLivedAssetUrlFamily,
} from "@t3tools/client-runtime/single-server/state/assets";
import type { AssetResource } from "@t3tools/contracts/single-server";
import { asset } from "~/state/assets";
import { useFilesystemReadAccess } from "~/state/filesystem";
import { usePreparedConnection } from "~/state/session";

export { makeLongLivedAssetUrlFamily } from "@t3tools/client-runtime/single-server/state/assets";
const longLivedAssetUrl = makeLongLivedAssetUrlFamily(asset.createUrl, { minLifeMs: 5 * 60_000 });

/** Pass null after adoption, so future renewals cannot reload an adopted document. */
export function useLongLivedAssetUrl(resource: AssetResource | null): AssetUrlState {
  const blocked = blockedAssetUrlState(resource, useFilesystemReadAccess(useMessages()));
  const prepared = usePreparedConnection();
  const result = useAtomValue(
    blocked !== null || resource === null ? EMPTY_ASSET_URL_ATOM : longLivedAssetUrl({ resource }),
  );
  if (blocked !== null) return blocked;
  return assetUrlStateFromResult(result, prepared._tag === "Some" ? prepared.value.httpUrl : null);
}
