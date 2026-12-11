import { request } from "@t3tools/client-runtime/single-server/rpc";
import { createProjectFaviconUrlAtomFamily } from "@t3tools/client-runtime/single-server/state/assets";
import * as Schema from "effect/Schema";
import { serverSession } from "./session";
import { projectFaviconCache } from "../assets/projectFaviconCache";
import { createRpcQueryAtomFamily } from "@t3tools/client-runtime/single-server/state/runtime";
import type { AssetResource } from "@t3tools/contracts/single-server";
import { WS_METHODS } from "@t3tools/contracts/single-server";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import * as Semaphore from "effect/Semaphore";
import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";

const limit = Semaphore.makeUnsafe(6);
const createUrl = createRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "assets:create-url",
  tag: WS_METHODS.assetsCreateUrl,
  execute: (input) => request(WS_METHODS.assetsCreateUrl, input).pipe(limit.withPermit),
  staleTimeMs: 30 * 60_000,
  idleTtlMs: 60 * 60_000,
  refreshIntervalMs: 30 * 60_000,
});
const collection = Atom.family((key: string) => {
  const resources = JSON.parse(key) as ReadonlyArray<AssetResource>;
  return Atom.make((get) => resources.map((resource) => get(createUrl({ resource })))).pipe(
    Atom.setIdleTTL(60 * 60_000),
  );
});
export const asset = {
  createUrl,
  createUrls: (input: { resources: ReadonlyArray<AssetResource> }) =>
    collection(JSON.stringify(input.resources)),
};
export interface ProjectFaviconTarget {
  readonly cwd: string;
  readonly faviconPath?: string | null | undefined;
}
export function projectFaviconResource(cwd: string, path: string | null | undefined) {
  return { _tag: "project-favicon" as const, cwd, ...(path ? { path } : {}) };
}
const decodeFaviconKey = Schema.decodeUnknownSync(
  Schema.Tuple([Schema.String, Schema.NullOr(Schema.String)]),
);
const baseUrl = Atom.make((get) =>
  Option.match(get(serverSession.preparedConnectionValueAtom), {
    onNone: () => null,
    onSome: (prepared) => prepared.httpUrl,
  }),
);
const favicons = createProjectFaviconUrlAtomFamily<ProjectFaviconTarget>({
  imageCache: projectFaviconCache,
  createUrl: (target) =>
    createUrl({ resource: projectFaviconResource(target.cwd, target.faviconPath) }),
  baseUrl: () => baseUrl,
  key: {
    encode: (target) => JSON.stringify([target.cwd, target.faviconPath ?? null]),
    decode: (key) => {
      const [cwd, faviconPath] = decodeFaviconKey(JSON.parse(key));
      return { cwd, faviconPath };
    },
  },
});
export function projectFaviconUrlAtom(target: ProjectFaviconTarget) {
  return favicons(target);
}
export function refreshProjectFaviconUrl(target: ProjectFaviconTarget) {
  appAtomRegistry.refresh(
    createUrl({ resource: projectFaviconResource(target.cwd, target.faviconPath) }),
  );
}
