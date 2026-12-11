import { subscribe, type RpcInput } from "@t3tools/client-runtime/single-server/rpc";
import {
  createAtomCommandScheduler,
  createRpcCommand,
  createRpcQueryAtomFamily,
  createRpcSubscriptionAtomFamily,
  createSubscriptionAtomFamily,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { WS_METHODS } from "@t3tools/contracts/single-server";
import * as Stream from "effect/Stream";
import { connectionAtomRuntime } from "../connection/runtime";
const lifecycleScheduler = createAtomCommandScheduler();
const statusScheduler = createAtomCommandScheduler();
const lifecycleConcurrency = {
  mode: "serial" as const,
  key: (input: { threadId: string }) => input.threadId,
};
export const preview = {
  list: createRpcQueryAtomFamily(connectionAtomRuntime, {
    label: "preview:list",
    tag: WS_METHODS.previewList,
    staleTimeMs: 5000,
  }),
  events: createSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "preview:events",
    subscribe: (input: RpcInput<typeof WS_METHODS.subscribePreviewEvents>) =>
      subscribe(WS_METHODS.subscribePreviewEvents, input).pipe(Stream.rechunk(1)),
  }),
  discoveredServers: createRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "preview:discovered",
    tag: WS_METHODS.subscribeDiscoveredLocalServers,
    idleTtlMs: 0,
  }),
  open: createRpcCommand(connectionAtomRuntime, {
    label: "preview:open",
    tag: WS_METHODS.previewOpen,
    scheduler: lifecycleScheduler,
    concurrency: lifecycleConcurrency,
  }),
  resize: createRpcCommand(connectionAtomRuntime, {
    label: "preview:resize",
    tag: WS_METHODS.previewResize,
    scheduler: lifecycleScheduler,
    concurrency: lifecycleConcurrency,
  }),
  adjust: createRpcCommand(connectionAtomRuntime, {
    label: "preview:adjust",
    tag: WS_METHODS.previewAdjust,
    scheduler: lifecycleScheduler,
    concurrency: lifecycleConcurrency,
  }),
  close: createRpcCommand(connectionAtomRuntime, {
    label: "preview:close",
    tag: WS_METHODS.previewClose,
    scheduler: lifecycleScheduler,
    concurrency: lifecycleConcurrency,
  }),
  clearProfile: createRpcCommand(connectionAtomRuntime, {
    label: "preview:clear-profile",
    tag: WS_METHODS.previewClearProfile,
  }),
  reportProfiles: createRpcCommand(connectionAtomRuntime, {
    label: "preview:report-profiles",
    tag: WS_METHODS.previewReportProfiles,
    concurrency: { mode: "latest", key: () => "profiles" },
  }),
  stopLocalServer: createRpcCommand(connectionAtomRuntime, {
    label: "preview:stop-local-server",
    tag: WS_METHODS.previewStopLocalServer,
  }),
  reportStatus: createRpcCommand(connectionAtomRuntime, {
    label: "preview:report-status",
    tag: WS_METHODS.previewReportStatus,
    scheduler: statusScheduler,
    concurrency: { mode: "latest", key: (input) => JSON.stringify([input.threadId, input.tabId]) },
  }),
};
