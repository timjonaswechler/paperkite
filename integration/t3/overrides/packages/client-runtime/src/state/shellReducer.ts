import type {
  OrchestrationV2ShellSnapshot,
  OrchestrationV2ShellStreamItem,
} from "@t3tools/contracts";
import * as Core from "../core/shellReducer.ts";
export type { MergeShellSnapshotOptions } from "../core/shellReducer.ts";
export type ShellStreamEvent = Extract<
  OrchestrationV2ShellStreamItem,
  { readonly sequence: number }
>;

export function reuseUnchangedThreadShells(
  previous: OrchestrationV2ShellSnapshot | null,
  next: OrchestrationV2ShellSnapshot,
): OrchestrationV2ShellSnapshot {
  return Core.reuseUnchangedThreadShells(previous, next);
}
export function mergeShellSnapshotProjects(
  previous: OrchestrationV2ShellSnapshot | null | undefined,
  next: OrchestrationV2ShellSnapshot,
  options?: Core.MergeShellSnapshotOptions,
): OrchestrationV2ShellSnapshot {
  return Core.mergeShellSnapshotProjects<OrchestrationV2ShellSnapshot>(previous, next, options);
}
export function applyShellStreamEvent(
  snapshot: OrchestrationV2ShellSnapshot,
  event: ShellStreamEvent,
): OrchestrationV2ShellSnapshot {
  return Core.applyShellStreamEvent(snapshot, event);
}
export function applyShellStreamEvents(
  snapshot: OrchestrationV2ShellSnapshot,
  events: ReadonlyArray<ShellStreamEvent>,
): OrchestrationV2ShellSnapshot {
  return Core.applyShellStreamEvents(snapshot, events);
}
