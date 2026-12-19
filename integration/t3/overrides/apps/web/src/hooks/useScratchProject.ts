import { RegistryContext } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { projectRef } from "@t3tools/client-runtime/single-server/references";
import type { Project } from "@t3tools/client-runtime/single-server/state/models";
import {
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/single-server/state/runtime";
import type { AtomRegistry } from "effect/reactivity";
import { msg } from "gt-react";
import { useContext } from "react";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { m } from "~/i18n/messages";
import { useServer, type ServerPresentation } from "~/state/environments";
import { projectCommands } from "~/state/projects";
import { useNewThreadHandler, type NewThreadHandler } from "./useHandleNewThread";

function reportScratchFailure(title: string, error: unknown) {
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title,
      description: thrownErrorMessage(error, m) ?? m(msg("An error occurred.")),
    }),
  );
}
export function createScratchProjectActions(input: {
  readonly server: () => ServerPresentation;
  readonly registry: AtomRegistry.AtomRegistry;
  readonly handleNewThread: NewThreadHandler;
}) {
  const scratchWorkspaceRootFor = () => {
    const server = input.server();
    return server.connection.phase === "connected"
      ? (server.serverConfig?.scratchWorkspaceRoot ?? null)
      : null;
  };
  const openScratchProject = async (
    failureTitle = m(msg("Could not start without a project")),
  ): Promise<Project | null> => {
    const result = await runAtomCommand(
      input.registry,
      projectCommands.openScratch,
      {},
      { reportFailure: false, reportDefect: true },
    );
    if (result._tag === "Success") return result.value;
    if (!isAtomCommandInterrupted(result))
      reportScratchFailure(failureTitle, squashAtomCommandFailure(result));
    return null;
  };
  const startScratchThread = async () => {
    const project = await openScratchProject();
    if (project)
      await input
        .handleNewThread(projectRef(project.id))
        .catch((error: unknown) =>
          reportScratchFailure(m(msg("Could not start without a project")), error),
        );
  };
  return { scratchWorkspaceRootFor, openScratchProject, startScratchThread };
}
export function useScratchProject() {
  const server = useServer();
  const registry = useContext(RegistryContext);
  const handleNewThread = useNewThreadHandler();
  return createScratchProjectActions({ server: () => server, registry, handleNewThread });
}
