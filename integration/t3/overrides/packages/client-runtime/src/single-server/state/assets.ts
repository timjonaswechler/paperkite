import { AssetResource, type AssetCreateUrlResult } from "@t3tools/contracts/single-server";
import * as Schema from "effect/Schema";
import type { AsyncResult, Atom } from "effect/reactivity";
import {
  makeRevisionedAssetUrlFamily as revisioned,
  makeLongLivedAssetUrlFamily as longLived,
} from "../../core/assets.ts";
export {
  resolveAssetUrl,
  EMPTY_ASSET_URL_ATOM,
  type AssetUrlState,
  blockedAssetUrlState,
  assetUrlStateFromResult,
  createProjectFaviconUrlAtomFamily,
} from "../../core/assets.ts";

interface AssetUrlTarget {
  readonly resource: AssetResource;
}
const decode = Schema.decodeUnknownSync(AssetResource);
const codec = {
  encode: (target: AssetUrlTarget) => JSON.stringify(target.resource),
  decode: (key: string): AssetUrlTarget => ({ resource: decode(JSON.parse(key)) }),
};
type CreateUrl = (
  target: AssetUrlTarget,
) => Atom.Atom<AsyncResult.AsyncResult<AssetCreateUrlResult, unknown>>;
export function makeRevisionedAssetUrlFamily(createUrl: CreateUrl, now: () => number = Date.now) {
  return revisioned(createUrl, codec, now);
}
export function makeLongLivedAssetUrlFamily(
  createUrl: CreateUrl,
  options: { readonly minLifeMs: number; readonly now?: () => number },
) {
  return longLived(createUrl, codec, options);
}
