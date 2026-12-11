import { useAtomValue } from "@effect/atom-react";
import { PREVIEW_STREAM_BASE_PATH } from "@t3tools/client-runtime/preview/server-browser-stream";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import type { DeviceHubAccess } from "@t3tools/client-runtime/device/hub-access";
import { serverSession } from "./session";

export class PreviewStreamAccessError extends Schema.TaggedError<
  PreviewStreamAccessError,
  { readonly brand: unique symbol }
>()("PreviewStreamAccessError", { cause: Schema.Defect() }) {
  override get message(): string {
    return "Could not resolve this server's preview stream.";
  }
}

const previewStreamAccessAtom = connectionAtomRuntime
  .atom((get) => {
    const prepared = Option.getOrNull(get(serverSession.preparedConnectionValueAtom));
    if (prepared === null) return Effect.never;
    return Effect.try({
      try: (): DeviceHubAccess => {
        const httpBase = new URL(PREVIEW_STREAM_BASE_PATH, prepared.httpUrl).href;
        return { httpBase, wsBase: httpBase.replace(/^http/, "ws"), query: {}, credentials: false };
      },
      catch: (cause) => new PreviewStreamAccessError({ cause }),
    });
  })
  .pipe(Atom.setIdleTTL(60000), Atom.withLabel("server:preview-stream-access"));
const retryingPreviewStreamAccessAtom = Atom.make((get) => {
  const result = get(previewStreamAccessAtom);
  if (AsyncResult.isFailure(result)) {
    const timer = setTimeout(() => get.refresh(previewStreamAccessAtom), 10000);
    get.addFinalizer(() => clearTimeout(timer));
  }
  return result;
});
export function usePreviewStreamAccess(options?: {
  readonly retry: boolean;
}): DeviceHubAccess | null {
  const result = useAtomValue(
    options?.retry ? retryingPreviewStreamAccessAtom : previewStreamAccessAtom,
  );
  return AsyncResult.isSuccess(result) ? result.value : null;
}
export function refreshPreviewStreamAccess(): void {
  appAtomRegistry.refresh(previewStreamAccessAtom);
}
export function readPreviewStreamAccess(refresh: boolean): Promise<DeviceHubAccess | null> {
  if (refresh) appAtomRegistry.refresh(previewStreamAccessAtom);
  return Effect.runPromise(
    AtomRegistry.getResult(appAtomRegistry, previewStreamAccessAtom, {
      suspendOnWaiting: true,
    }).pipe(
      Effect.timeout("10 seconds"),
      Effect.orElseSucceed(() => null),
    ),
  );
}
