import type { ModelSelection, OrchestrationV2Run, ServerProvider } from "@t3tools/contracts";
import type { HandoffEndpoints } from "../handoff.ts";
export interface PendingHandoffProjection {
  readonly runs: ReadonlyArray<
    Pick<OrchestrationV2Run, "status" | "startedAt" | "contextHandoffId" | "modelSelection">
  >;
  readonly visibleTurnItems: ReadonlyArray<unknown>;
}
export function resolvePendingHandoff(
  projection: PendingHandoffProjection | null | undefined,
  selection: ModelSelection | null | undefined,
  providers: ReadonlyArray<ServerProvider>,
): HandoffEndpoints | null {
  // A thread with an empty timeline has nothing to hand off. Any loaded row
  // counts: paging can leave a window of only tool rows.
  if (!projection?.visibleTurnItems.length) return null;
  // The handoff row is committed before the provider starts. Use its destination
  // during startup so the footer does not duplicate the committed handoff.
  const from = projection.runs.findLast(
    (run) =>
      run.status !== "rolled_back" &&
      (run.startedAt !== null || (run.status === "starting" && run.contextHandoffId !== null)),
  )?.modelSelection;
  if (from === undefined || selection == null) return null;
  const source = providers.find((provider) => provider.instanceId === from.instanceId);
  const target = providers.find((provider) => provider.instanceId === selection.instanceId);
  const needsHandoff =
    from.instanceId !== selection.instanceId &&
    (source?.continuation?.groupKey === undefined ||
      source.driver !== target?.driver ||
      source.continuation.groupKey !== target.continuation?.groupKey);
  return needsHandoff ? { from: [from], to: selection } : null;
}
