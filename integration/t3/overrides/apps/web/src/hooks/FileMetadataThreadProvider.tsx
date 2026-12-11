import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/single-server";
import { useAtomValue } from "@effect/atom-react";
import { ThreadRef } from "@t3tools/contracts/single-server";
import { isRepositoryCheckpointScope } from "@t3tools/client-runtime/state/thread-repositories";
import { resolveWorkspaceFilePath } from "@t3tools/shared/path";
import { Atom } from "effect/reactivity";
import { createContext, useEffect, useRef, type ReactNode } from "react";
import { projectCommands } from "../state/projects";
import { useAtomCommand } from "../state/use-atom-command";
export const FileMetadataThreadContext = createContext<ThreadRef | null>(null);
const EMPTY_RETENTION = Atom.make(undefined);

/** Keeps fetched metadata across virtualized message-row unmounts. */
export function FileMetadataThreadProvider(props: {
  threadRef: ThreadRef | null;
  cwd: string | undefined;
  checkpoints: OrchestrationV2ThreadProjection["checkpoints"] | undefined;
  checkpointScopes: OrchestrationV2ThreadProjection["checkpointScopes"] | undefined;
  children?: ReactNode;
}) {
  const { threadRef, cwd, checkpoints, checkpointScopes, children } = props;
  useAtomValue(threadRef ? projectCommands.fileMetadataThread(threadRef) : EMPTY_RETENTION);
  const invalidate = useAtomCommand(projectCommands.invalidateFileMetadata, {
    reportFailure: false,
  });
  const previous = useRef<{
    threadId: ThreadRef["threadId"];
    cwd: string;
    checkpoints: OrchestrationV2ThreadProjection["checkpoints"];
  } | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- invalidates the server file metadata cache for files whose checkpoints changed
  useEffect(() => {
    if (!threadRef || !cwd || !checkpoints) {
      previous.current = null;
      return;
    }
    const before = previous.current;
    previous.current = {
      ...threadRef,
      cwd,
      checkpoints,
    };
    if (!before || before.threadId !== threadRef.threadId || before.cwd !== cwd) return;
    const oldById = new Map(before.checkpoints.map((checkpoint) => [checkpoint.id, checkpoint]));
    // A tracked repository's files are relative to its own folder, not the thread's.
    const repositoryCwdByScope = new Map(
      checkpointScopes?.flatMap((scope) =>
        isRepositoryCheckpointScope(scope) ? [[scope.id, scope.cwd] as const] : [],
      ),
    );
    const paths = new Set<string>();
    const add = (checkpoint: OrchestrationV2ThreadProjection["checkpoints"][number]) => {
      const root = repositoryCwdByScope.get(checkpoint.scopeId) ?? cwd;
      for (const file of checkpoint.files) paths.add(resolveWorkspaceFilePath(file.path, root));
    };
    for (const checkpoint of checkpoints) {
      const old = oldById.get(checkpoint.id);
      oldById.delete(checkpoint.id);
      if (old?.files === checkpoint.files && old?.status === checkpoint.status) continue;
      add(checkpoint);
      if (old) add(old);
    }
    for (const checkpoint of oldById.values()) add(checkpoint);
    if (paths.size > 0)
      void invalidate({
        paths: [...paths],
      });
  }, [threadRef, cwd, checkpoints, checkpointScopes, invalidate]);
  return <FileMetadataThreadContext value={threadRef}>{children}</FileMetadataThreadContext>;
}
