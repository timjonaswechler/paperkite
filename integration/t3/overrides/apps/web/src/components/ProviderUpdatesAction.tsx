import { m } from "../i18n/messages";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { AuthProvidersManageScope, PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts/single-server";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { useRef, useState } from "react";
import { T, useGT } from "gt-react";
import { useServer, useServerProviders } from "~/state/environments";
import { server } from "~/state/server";
import { useServerScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  canOneClickUpdateProviderCandidate,
  collectProviderUpdateCandidates,
  getProviderUpdateRunToastView,
  type ProviderUpdateRun,
} from "./ProviderUpdateLaunchNotification.logic";
import { Button } from "./ui/button";
import { stackedThreadToast, toastManager } from "./ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";
export function useCheckProviderUpdates() {
  const gt = useGT();
  const current = useServer();
  const canManage = useServerScope(AuthProvidersManageScope);
  const refreshProviders = useAtomCommand(server.refreshProviders, {
    reportFailure: false,
  });
  const inFlight = useRef<Promise<void> | null>(null);
  const check = async (quiet: boolean) => {
    if (!canManage || current.connection.phase !== "connected") return;
    const result = await refreshProviders({
      refreshModels: true,
    });
    if (quiet || result._tag !== "Failure" || isAtomCommandInterrupted(result)) return;
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: gt("Could not check provider updates"),
        description:
          thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt("Refresh failed."),
      }),
    );
  };
  return ({
    quiet = false,
  }: {
    readonly quiet?: boolean;
  } = {}) => {
    if (inFlight.current) return inFlight.current;
    const running = check(quiet).finally(() => {
      inFlight.current = null;
    });
    inFlight.current = running;
    return running;
  };
}
export function useProviderUpdates() {
  const current = useServer();
  const canManage = useServerScope(AuthProvidersManageScope);
  const providers = useServerProviders();
  const updateProvider = useAtomCommand(server.updateProvider, {
    reportFailure: false,
  });
  const candidates =
    canManage && current.connection.phase === "connected"
      ? collectProviderUpdateCandidates(providers).filter((candidate) =>
          canOneClickUpdateProviderCandidate(candidate, providers),
        )
      : [];
  const updateAll = async ({
    quiet = false,
  }: {
    readonly quiet?: boolean;
  } = {}) => {
    const runs = await Promise.all(
      candidates.map(async (candidate): Promise<ProviderUpdateRun> => ({
        machineLabel: current.label,
        driver: candidate.driver,
        instanceId: candidate.instanceId,
        result: await updateProvider({
          provider: candidate.driver,
          instanceId: candidate.instanceId,
        }),
      })),
    );
    const view = quiet ? null : getProviderUpdateRunToastView(runs);
    if (view)
      toastManager.add(
        stackedThreadToast({
          ...view,
          description: <span className="whitespace-pre-line">{view.description}</span>,
        }),
      );
    return runs;
  };
  return {
    candidates,
    updateAll,
  };
}
export function ProviderUpdatesAction() {
  const { candidates, updateAll } = useProviderUpdates();
  const pending = useRef(false);
  const [isPending, setIsPending] = useState(false);
  if (candidates.length === 0 && !isPending) return null;
  const handleUpdate = async () => {
    if (pending.current) return;
    pending.current = true;
    setIsPending(true);
    await settlePromise(() => updateAll());
    pending.current = false;
    setIsPending(false);
  };
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="xs"
            variant="ghost-muted"
            disabled={isPending}
            onClick={() => void handleUpdate()}
          >
            {isPending ? <T>Updating…</T> : <T>Update all</T>}
          </Button>
        }
      />
      <TooltipPopup side="top">
        {candidates
          .map((candidate) => PROVIDER_DISPLAY_NAMES[candidate.driver] ?? candidate.driver)
          .join(", ")}
      </TooltipPopup>
    </Tooltip>
  );
}
