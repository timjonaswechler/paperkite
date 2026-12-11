import type { AssetCreateUrlResult, AssetImageDimensions, AssetResource } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { isProjectFaviconFallbackUrl } from "@t3tools/shared/projectFavicon";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";

export interface AssetUrlTargetCodec<Target> {
  readonly encode: (target: Target) => string;
  readonly decode: (key: string) => Target;
}

const decodeRevisionedAssetUrlKey = Schema.decodeUnknownSync(
  Schema.Tuple([Schema.String, Schema.NullOr(Schema.String)]),
);

export function resolveAssetUrl(httpBaseUrl: string, relativeUrl: string): string | null {
  try {
    return new URL(relativeUrl, httpBaseUrl).toString();
  } catch {
    return null;
  }
}

export const EMPTY_ASSET_URL_ATOM = Atom.make(AsyncResult.initial<never, never>(false)).pipe(
  Atom.withLabel("asset-url:empty"),
);

export type AssetUrlState =
  | { readonly _tag: "Loading" }
  | {
      readonly _tag: "Failure";
      readonly reason?: "missing-file-access";
    }
  | {
      readonly _tag: "Success";
      readonly url: string;
      readonly expiresAt: number;
      readonly sourcePath?: string;
      readonly imageDimensions?: AssetImageDimensions;
      readonly fileRevision?: string;
    };

export function blockedAssetUrlState(
  resource: AssetResource | null,
  fileAccess: {
    readonly canReadFiles: boolean;
    readonly isPending: boolean;
    readonly error: string | null;
  },
): AssetUrlState | null {
  if (
    resource === null ||
    fileAccess.canReadFiles ||
    (resource._tag !== "workspace-file" &&
      resource._tag !== "media-file" &&
      resource._tag !== "draft-workspace-file" &&
      !(resource._tag === "native-app-icon" && resource.app._tag === "app-path"))
  ) {
    return null;
  }
  if (fileAccess.isPending) return { _tag: "Loading" };
  return fileAccess.error === null
    ? { _tag: "Failure", reason: "missing-file-access" }
    : { _tag: "Failure" };
}

export function assetUrlStateFromResult(
  result: AsyncResult.AsyncResult<AssetCreateUrlResult, unknown>,
  httpBaseUrl: string | null,
): AssetUrlState {
  if (result._tag === "Failure") return { _tag: "Failure" };
  if (httpBaseUrl === null || result._tag !== "Success") return { _tag: "Loading" };
  const url = resolveAssetUrl(httpBaseUrl, result.value.relativeUrl);
  if (url === null) return { _tag: "Failure" };
  return {
    _tag: "Success",
    url,
    expiresAt: result.value.expiresAt,
    ...(result.value.sourcePath !== undefined ? { sourcePath: result.value.sourcePath } : {}),
    ...(result.value.imageDimensions !== undefined
      ? { imageDimensions: result.value.imageDimensions }
      : {}),
    ...(result.value.fileRevision !== undefined ? { fileRevision: result.value.fileRevision } : {}),
  };
}

const isSettled = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  !AsyncResult.isInitial(result) && !result.waiting;

const KEEP_URL_MIN_LIFE_MS = 5 * 60_000;

/**
 * A re-mint signs a new URL even when the file is unchanged, and a new URL reloads the image.
 * Keep the shown URL while the server reports the same file revision and it has time left.
 */
function keepUnchangedFile(
  shown: AsyncResult.AsyncResult<AssetCreateUrlResult, unknown>,
  next: AsyncResult.AsyncResult<AssetCreateUrlResult, unknown>,
  now: number,
) {
  if (
    shown._tag !== "Success" ||
    next._tag !== "Success" ||
    next.value.fileRevision === undefined ||
    next.value.fileRevision !== shown.value.fileRevision ||
    shown.value.expiresAt - now <= KEEP_URL_MIN_LIFE_MS
  ) {
    return next;
  }
  const kept = AsyncResult.success(shown.value);
  return next.waiting ? AsyncResult.waiting(kept) : kept;
}

/**
 * The URL is minted per resource and shared across revisions, so reading a
 * different revision (even an earlier one after a revert) re-mints it. An
 * in-flight mint is shared only on first read; after an edit the server must
 * re-read the file, so the re-mint waits for that mint to settle.
 */
export function makeRevisionedAssetUrlFamily<Target>(
  createUrl: (target: Target) => Atom.Atom<AsyncResult.AsyncResult<AssetCreateUrlResult, unknown>>,
  codec: AssetUrlTargetCodec<Target>,
  now: () => number = Date.now,
) {
  // Outside the nodes: a node is dropped once unmounted, and the next read of
  // its revision must still see the revisions minted since. Never pruned on
  // purpose: pruning would forget the revision and re-mint on the next mount.
  // It holds one short entry per file shown, and goes with the registry.
  const mintedUnder = new WeakMap<AtomRegistry.AtomRegistry, Map<string, string | null>>();
  // Also per resource: a new revision builds a new node, which must keep the URL on screen.
  const shownUnder = new WeakMap<
    AtomRegistry.AtomRegistry,
    Map<string, AsyncResult.AsyncResult<AssetCreateUrlResult, unknown>>
  >();
  const family = Atom.family((key: string) => {
    const [resourceKey, revision] = decodeRevisionedAssetUrlKey(JSON.parse(key));
    const query = createUrl(codec.decode(resourceKey));
    return Atom.transform(
      query,
      (get) => {
        let minted = mintedUnder.get(get.registry);
        if (minted === undefined) {
          minted = new Map();
          mintedUnder.set(get.registry, minted);
        }
        const firstRead = !minted.has(resourceKey);
        let pending = minted.get(resourceKey) !== revision;
        const current = get.once(query);
        if (pending && (firstRead || isSettled(current))) {
          pending = false;
          minted.set(resourceKey, revision);
          if (isSettled(current)) get.refresh(query);
        }
        let shownByResource = shownUnder.get(get.registry);
        if (shownByResource === undefined) {
          shownByResource = new Map();
          shownUnder.set(get.registry, shownByResource);
        }
        const show = (value: AsyncResult.AsyncResult<AssetCreateUrlResult, unknown>) => {
          const previous = shownByResource.get(resourceKey);
          const shown = previous === undefined ? value : keepUnchangedFile(previous, value, now());
          shownByResource.set(resourceKey, shown);
          return shown;
        };
        get.subscribe(query, (value) => {
          get.setSelf(show(value));
          if (!pending || !isSettled(value)) return;
          pending = false;
          minted.set(resourceKey, revision);
          get.refresh(query);
        });
        return show(get.once(query));
      },
      { initialValueTarget: query },
      // No idle TTL: each mount rebuilds the node, so a revision read again after
      // another one is compared against the record instead of a cached node.
    ).pipe(Atom.setIdleTTL(0));
  });
  return (target: Target & { readonly revision: string | null }) =>
    family(JSON.stringify([codec.encode(target), target.revision]));
}

export function makeLongLivedAssetUrlFamily<Target>(
  createUrl: (target: Target) => Atom.Atom<AsyncResult.AsyncResult<AssetCreateUrlResult, unknown>>,
  codec: AssetUrlTargetCodec<Target>,
  options: { readonly minLifeMs: number; readonly now?: () => number },
) {
  const now = options.now ?? Date.now;
  const family = Atom.family((key: string) => {
    const query = createUrl(codec.decode(key));
    return Atom.transform(
      query,
      (get) => {
        let minting = false;
        const settle = (
          value: AsyncResult.AsyncResult<AssetCreateUrlResult, unknown>,
        ): AsyncResult.AsyncResult<AssetCreateUrlResult, unknown> => {
          if (value._tag !== "Success") return value;
          const lasts = value.value.expiresAt - now() > options.minLifeMs;
          // An expiring URL must not be handed out while its successor mints,
          // whichever reader started the mint.
          if (value.waiting) return lasts ? value : AsyncResult.initial(true);
          if (minting || lasts) return value;
          minting = true;
          get.refresh(query);
          return AsyncResult.initial(true);
        };
        get.subscribe(query, (value) => get.setSelf(settle(value)));
        return settle(get.once(query));
      },
      { initialValueTarget: query },
      // Each mount gets its own node, so a later mount may mint again.
    ).pipe(Atom.setIdleTTL(0));
  });
  return (target: Target) => family(codec.encode(target));
}

export interface ProjectFaviconImageCache<Target> {
  readonly peek: (target: Target) => string | null;
  readonly resolve: (
    target: Target,
    url: string | null,
    signal: AbortSignal,
  ) => Promise<string | null>;
}

/** Same query, retained-image and bounded-cache lifecycle for genuine SDK and product resources. */
export function createProjectFaviconUrlAtomFamily<Target>(input: {
  readonly imageCache?: ProjectFaviconImageCache<Target>;
  readonly createUrl: (
    target: Target,
  ) => Atom.Atom<AsyncResult.AsyncResult<AssetCreateUrlResult, unknown>>;
  readonly baseUrl: (target: Target) => Atom.Atom<string | null>;
  readonly refreshSignal?: (target: Target) => Atom.Atom<unknown>;
  readonly key: AssetUrlTargetCodec<Target>;
}) {
  const family = Atom.family((key: string) => {
    const target = input.key.decode(key);
    const query = input.createUrl(target);
    const signal = input.refreshSignal?.(target);
    const request = signal === undefined ? query : query.pipe(Atom.makeRefreshOnSignal(signal));
    const baseUrl = input.baseUrl(target);
    const resolvedUrl = Atom.make((get): string | null => {
      const state = assetUrlStateFromResult(get(request), get(baseUrl));
      return state._tag === "Success" ? state.url : Option.getOrNull(get.self<string | null>());
    }).pipe(Atom.setIdleTTL(60 * 60_000));
    const cache = input.imageCache;
    if (!cache) return resolvedUrl;
    const image = Atom.make((get) => {
      get(request);
      const url = get(resolvedUrl);
      return Effect.promise((signal) => cache.resolve(target, url, signal));
    }).pipe(Atom.setIdleTTL(60 * 60_000));
    return Atom.make((get): string | null => {
      const result = get(image);
      if (isProjectFaviconFallbackUrl(get(resolvedUrl))) return null;
      return AsyncResult.getOrElse(result, () => cache.peek(target));
    }).pipe(Atom.setIdleTTL(60 * 60_000));
  });
  return (target: Target) => family(input.key.encode(target));
}
