import { layer as connectionLayer } from "@t3tools/client-runtime/single-server/connection";
import { sessionLayer } from "@t3tools/client-runtime/single-server/rpc";
import { ShellSnapshotLoader } from "@t3tools/client-runtime/single-server/state/shell";
import {
  BoundedThreadSnapshotLoader,
  ThreadHistoryController,
} from "@t3tools/client-runtime/single-server/state/threads";
import * as Layer from "effect/Layer";
import { Atom } from "effect/reactivity";
import * as BackgroundActivityReporter from "../lib/backgroundActivityReporter";
import * as Runtime from "../lib/runtime";
import * as Platform from "./platform";
import * as Storage from "./storage";

const transport = connectionLayer.pipe(
  Layer.provide(
    sessionLayer({
      environmentThemes: true,
      usageLimitSources: true,
      usageLimitsCommand: true,
      providerCatalogsOnDemand: true,
      providerCatalogDigests: true,
      providerStatusDeltas: true,
    }),
  ),
  Layer.provideMerge(Platform.layer),
  Layer.provideMerge(Runtime.layer),
);
const snapshots = Layer.mergeAll(
  ThreadHistoryController.layer,
  BoundedThreadSnapshotLoader.layer,
  ShellSnapshotLoader.layer,
).pipe(
  Layer.provideMerge(transport),
  Layer.provideMerge(Storage.layer),
  Layer.provideMerge(BackgroundActivityReporter.layerObserver),
);
const connectionLayerWithPlatform = BackgroundActivityReporter.layer.pipe(
  Layer.provideMerge(snapshots),
);
export const connectionAtomRuntime = Atom.runtime(connectionLayerWithPlatform);
