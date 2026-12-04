import { AuthDiagnosticsReadScope } from "@t3tools/contracts";
import { AuthEnvironmentMaintainScope } from "@t3tools/contracts";
import type { ResourceTelemetryHistoryInput, ResourceTelemetrySnapshot } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { msg, useMessages } from "gt-react";

import { m } from "../i18n/messages";
import { useServerQuery } from "../state/query";
import { server } from "../state/server";
import { readServerScope, useServerScope } from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";

export interface ResourceTelemetryState {
  readonly data: ResourceTelemetrySnapshot | null;
  readonly error: string | null;
  readonly isPending: boolean;
  readonly refresh: () => void;
  readonly retry: () => Promise<ResourceTelemetrySnapshot>;
}

export function useResourceTelemetry(): ResourceTelemetryState {
  const canReadDiagnostics = useServerScope(AuthDiagnosticsReadScope);
  const resolve = useMessages();
  const query = useServerQuery(!canReadDiagnostics ? null : server.resourceTelemetry({}), resolve);
  const retryCommand = useAtomCommand(server.retryResourceTelemetry, {
    reportFailure: false,
  });
  const retry = async () => {
    if (
      !readServerScope(AuthEnvironmentMaintainScope) ||
      !readServerScope(AuthDiagnosticsReadScope)
    ) {
      throw new Error(m(msg("This connection cannot restart the resource monitor.")));
    }
    const result = await retryCommand({});
    if (result._tag === "Failure") {
      throw Cause.squash(result.cause);
    }
    query.refresh();
    return result.value.snapshot;
  };

  // The live subscription keeps waiting for updates after its first snapshot.
  const isPending = query.isPending && query.data === null && query.error === null;
  return { ...query, isPending, retry };
}

export function useResourceTelemetryHistory(input: ResourceTelemetryHistoryInput) {
  const canReadDiagnostics = useServerScope(AuthDiagnosticsReadScope);
  const resolve = useMessages();
  return useServerQuery(
    !canReadDiagnostics ? null : server.resourceTelemetryHistory(input),
    resolve,
  );
}
