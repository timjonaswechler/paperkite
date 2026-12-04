import {
  AuthFilesystemReadScope,
  WS_METHODS,
  sessionGrantsScope,
  type SessionGrantInput,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

import {
  connectionErrorText,
  type EnvironmentConnectionPresentation,
} from "../connection/presentation.ts";
import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand, createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

const BROWSE_IDLE_TTL_MS = 5_000;

export function resolveFilesystemReadAccess(
  input: {
    readonly isCatalogReady: boolean;
    readonly connection: Pick<
      EnvironmentConnectionPresentation,
      "phase" | "error" | "i18nError"
    > | null;
    readonly session: SessionGrantInput | null;
    readonly sessionError: string | null;
  },
  resolve: MFunctionType = mFallback,
) {
  if (input.sessionError !== null) {
    return { canReadFiles: false, isPending: false, error: input.sessionError };
  }
  if (input.session === null) {
    // Wait for the catalog before interpreting a missing presentation as offline.
    // Once ready, an offline environment cannot finish its session check.
    const isPending =
      !input.isCatalogReady ||
      input.connection?.phase === "connected" ||
      input.connection?.phase === "connecting" ||
      input.connection?.phase === "reconnecting";
    return {
      canReadFiles: false,
      isPending,
      error: isPending
        ? null
        : ((input.connection === null ? null : connectionErrorText(input.connection, resolve)) ??
          resolve(msg("This environment is not connected."))),
    };
  }
  return {
    canReadFiles: sessionGrantsScope(input.session, AuthFilesystemReadScope),
    isPending: false,
    error: null,
  };
}

export {
  getFilesystemBrowsePath,
  filterFilesystemBrowseEntries,
  getFilesystemBrowseTabCompletion,
  createBrowseNavigationCoordinator,
} from "../core/filesystemBrowse.ts";

export function createFilesystemEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    getMetadata: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:filesystem:get-metadata",
      tag: WS_METHODS.filesystemGetMetadata,
    }),
    browse: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:filesystem:browse",
      tag: WS_METHODS.filesystemBrowse,
      // A listing mirrors a directory that can change outside the app, so reopening a picker
      // lists it again. The short TTL only keeps the old listing on screen while it refreshes.
      idleTtlMs: BROWSE_IDLE_TTL_MS,
      staleTimeMs: 0,
    }),
    /** Repositories under a folder and in its `.code-workspace` file, read from disk each time. */
    scanFolders: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:workspace:scan-folders",
      tag: WS_METHODS.workspaceScanFolders,
      staleTimeMs: 0,
    }),
    /** A project's tracked folders with what is on disk now: a repository, plain files, or gone. */
    listFolders: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:workspace:list-folders",
      tag: WS_METHODS.workspaceListFolders,
      staleTimeMs: 0,
    }),
    /** The task folder a thread's `worktreePath` belongs to, with each repository's worktree. */
    taskFolder: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:workspace:task-folder",
      tag: WS_METHODS.workspaceTaskFolder,
      staleTimeMs: 0,
    }),
    addTaskFolderRepository: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:workspace:add-task-folder-repository",
      tag: WS_METHODS.workspaceAddTaskFolderRepository,
    }),
  };
}
