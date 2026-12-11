import {
  ProjectId,
  type ProjectReadFileResult,
  type ProjectRef,
  WS_METHODS,
} from "@t3tools/contracts/single-server";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import { Atom, AtomRegistry } from "effect/reactivity";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { msg } from "gt-react";
import { m as mFallback } from "../i18n/messages";

import type { ServerConnection } from "@t3tools/client-runtime/single-server/connection";
import { type RpcInput, type RpcSuccess, request } from "@t3tools/client-runtime/single-server/rpc";
import type { Project } from "@t3tools/client-runtime/single-server/state/models";
import {
  createAtomCommandScheduler,
  createCommand,
  createRpcCommand,
  createRpcQueryAtomFamily,
} from "@t3tools/client-runtime/single-server/state/runtime";
import { resolveWorkspaceFilePath } from "@t3tools/shared/path";
import { createFileMetadataAtoms } from "./fileMetadata.ts";
import { createProject, deleteProject, updateProject } from "./operations";

export type { CreateProjectInput, DeleteProjectInput, UpdateProjectInput } from "./operations";

export type OptimisticProjectFile = {
  readonly data: ProjectReadFileResult;
} & (
  | { readonly saved: false }
  | {
      readonly saved: true;
      /** Only this query's next successful answer can replace the saved contents. */
      readonly confirmingQuery: Atom.Atom<unknown>;
    }
);

export interface OptimisticProjectFileTarget {
  readonly cwd: string;
  readonly relativePath: string;
}

function optimisticProjectFileKey(target: OptimisticProjectFileTarget): string {
  return JSON.stringify([target.cwd, target.relativePath]);
}

function writtenFilePaths(
  input: RpcInput<typeof WS_METHODS.projectsWriteFile>,
  result: RpcSuccess<typeof WS_METHODS.projectsWriteFile>,
) {
  return new Set(
    [result.relativePath, input.relativePath].map((path) =>
      resolveWorkspaceFilePath(path, input.cwd),
    ),
  );
}

export class ScratchProjectNotLoadedError extends Schema.TaggedError<ScratchProjectNotLoadedError>()(
  "ScratchProjectNotLoadedError",
  { projectId: ProjectId },
) {
  override get message(): string {
    return mFallback(
      msg("The folder for threads without a project has not reached this device yet. Try again."),
    );
  }
}

export function createProjectCommands<R, E>(
  runtime: Atom.AtomRuntime<ServerConnection | SecureRandom.SecureRandom | R, E>,
  options: {
    readonly projectAtom: (ref: ProjectRef) => Atom.Atom<Project | null>;
  },
) {
  const fileMetadata = createFileMetadataAtoms(runtime);
  const projectScheduler = createAtomCommandScheduler();
  const fileScheduler = createAtomCommandScheduler();
  const optimisticFileFamily = Atom.family((key: string) =>
    Atom.make<OptimisticProjectFile | null>(null).pipe(
      Atom.withLabel(`server-data:projects:optimistic-file:${key}`),
    ),
  );
  const readFile = createRpcQueryAtomFamily(runtime, {
    label: "server-data:projects:read-file",
    tag: WS_METHODS.projectsReadFile,
    staleTimeMs: 30_000,
    idleTtlMs: 5 * 60_000,
    onAnswer: (target, _value, registry): Effect.Effect<void> =>
      Effect.sync(() => {
        const atom = optimisticFileFamily(optimisticProjectFileKey(target));
        const overlay = registry.get(atom);
        if (overlay?.saved && overlay.confirmingQuery === readFile(target))
          registry.set(atom, null);
      }),
    execute: (input) =>
      fileMetadata.seedAfterRead(
        request(WS_METHODS.projectsReadFile, input),
        (result, isCurrent) =>
          result.exists === false
            ? Effect.void
            : fileMetadata.rememberFile(input.cwd, result, isCurrent),
      ),
  });
  const projectConcurrency = {
    mode: "serial" as const,
    key: (input: { projectId: string }) => input.projectId,
  };
  return {
    fileMetadata: fileMetadata.metadata,
    fileMetadataThread: fileMetadata.retainThread,
    invalidateFileMetadata: createCommand(runtime, {
      label: "server-data:filesystem:invalidate-metadata",
      execute: (input: { paths: ReadonlyArray<string> }, registry) =>
        Effect.forEach([...new Set(input.paths)], (path) =>
          fileMetadata
            .invalidate(path)
            .pipe(Effect.tap(() => Effect.sync(() => fileMetadata.refreshPath(path, registry)))),
        ),
    }),
    searchEntries: createRpcQueryAtomFamily(runtime, {
      label: "server-data:projects:search-entries",
      tag: WS_METHODS.projectsSearchEntries,
      staleTimeMs: 15_000,
      execute: (input) =>
        fileMetadata.seedAfterRead(
          request(WS_METHODS.projectsSearchEntries, input),
          (result, isCurrent) => fileMetadata.rememberEntries(input.cwd, result.entries, isCurrent),
        ),
    }),
    listEntries: createRpcQueryAtomFamily(runtime, {
      label: "server-data:projects:list-entries",
      tag: WS_METHODS.projectsListEntries,
      staleTimeMs: 30_000,
      idleTtlMs: 5 * 60_000,
      execute: (input) =>
        fileMetadata.seedAfterRead(
          request(WS_METHODS.projectsListEntries, input),
          (result, isCurrent) => fileMetadata.rememberEntries(input.cwd, result.entries, isCurrent),
        ),
    }),
    listIgnoredFiles: createRpcQueryAtomFamily(runtime, {
      label: "server-data:projects:list-ignored-files",
      tag: WS_METHODS.projectsListIgnoredFiles,
      staleTimeMs: 15_000,
    }),
    readFile,
    optimisticFile: (target: OptimisticProjectFileTarget) =>
      optimisticFileFamily(optimisticProjectFileKey(target)),
    create: createCommand(runtime, {
      label: "server-data:commands:project:create",
      execute: createProject,
      scheduler: projectScheduler,
      concurrency: projectConcurrency,
    }),
    update: createCommand(runtime, {
      label: "server-data:commands:project:update",
      execute: updateProject,
      scheduler: projectScheduler,
      concurrency: projectConcurrency,
    }),
    delete: createCommand(runtime, {
      label: "server-data:commands:project:delete",
      execute: deleteProject,
      scheduler: projectScheduler,
      concurrency: projectConcurrency,
    }),
    // Finds or creates the environment's Scratch project and resolves once the
    // project is in the client store, since drafts key off its stored path.
    openScratch: createCommand(runtime, {
      label: "server-data:projects:open-scratch",
      execute: (input: RpcInput<typeof WS_METHODS.projectsEnsureScratch>, registry) =>
        request(WS_METHODS.projectsEnsureScratch, input).pipe(
          Effect.flatMap(({ projectId }) =>
            AtomRegistry.toStream(registry, options.projectAtom({ projectId })).pipe(
              Stream.filter(Predicate.isNotNull),
              Stream.runHead,
              Effect.timeoutOption("10 seconds"),
              Effect.map(Option.flatten),
              Effect.flatMap(
                Option.match({
                  onSome: Effect.succeed,
                  onNone: () => Effect.fail(new ScratchProjectNotLoadedError({ projectId })),
                }),
              ),
            ),
          ),
        ),
      scheduler: projectScheduler,
      concurrency: { mode: "serial", key: () => "server" },
    }),
    createNew: createRpcCommand(runtime, {
      label: "server-data:projects:create-new",
      tag: WS_METHODS.projectsCreateNew,
      scheduler: projectScheduler,
      concurrency: { mode: "serial", key: () => "server" },
    }),
    createFromThread: createRpcCommand(runtime, {
      label: "server-data:projects:create-from-thread",
      tag: WS_METHODS.projectsCreateFromThread,
      scheduler: projectScheduler,
      concurrency: { mode: "serial", key: () => "server" },
    }),
    writeFile: createCommand(runtime, {
      label: "server-data:projects:write-file",
      scheduler: fileScheduler,
      concurrency: {
        mode: "serial",
        key: (input: RpcInput<typeof WS_METHODS.projectsWriteFile>) =>
          JSON.stringify([input.cwd, input.relativePath]),
      },
      execute: (input: RpcInput<typeof WS_METHODS.projectsWriteFile>, registry) =>
        request(WS_METHODS.projectsWriteFile, input).pipe(
          Effect.tap((result) =>
            Effect.forEach(writtenFilePaths(input, result), (path) =>
              fileMetadata
                .invalidate(path)
                .pipe(
                  Effect.tap(() => Effect.sync(() => fileMetadata.refreshPath(path, registry))),
                ),
            ),
          ),
        ),
    }),
  };
}
