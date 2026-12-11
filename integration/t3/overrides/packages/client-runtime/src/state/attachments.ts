import {
  type EnvironmentId,
  type AttachmentCreateUploadUrlInput,
  type AttachmentDeleteInput,
  type AttachmentCreateUploadUrlResult,
} from "@t3tools/contracts";
import type { Atom, AtomRegistry, AsyncResult } from "effect/reactivity";
import type { AtomCommand } from "./runtime.ts";
import {
  verifyPersistedAttachmentUpload as verifyCoreUpload,
  runAttachmentUploadCycle as runCoreUploadCycle,
} from "../core/attachments.ts";
export {
  formatAttachmentSize,
  type PersistedAttachmentVerification,
  type AttachmentUploadCycleResult,
} from "../core/attachments.ts";

function unscopedCommand<W, A, E>(
  command: AtomCommand<{ readonly environmentId: EnvironmentId; readonly input: W }, A, E>,
  environmentId: EnvironmentId,
): AtomCommand<W, A, E> {
  return {
    label: command.label,
    run: (registry, input) => command.run(registry, { environmentId, input }),
  };
}
export function verifyPersistedAttachmentUpload<A, E>(input: {
  readonly registry: AtomRegistry.AtomRegistry;
  readonly environmentId: EnvironmentId;
  readonly attachmentId: string;
  readonly createAssetUrl: (query: {
    readonly environmentId: EnvironmentId;
    readonly input: {
      readonly resource: { readonly _tag: "attachment"; readonly attachmentId: string };
    };
  }) => Atom.Atom<AsyncResult.AsyncResult<A, E>>;
}) {
  return verifyCoreUpload({
    ...input,
    createAssetUrl: (query) =>
      input.createAssetUrl({ environmentId: input.environmentId, input: query }),
  });
}
export function runAttachmentUploadCycle<E, RE, TE>(
  input: Omit<Parameters<typeof runCoreUploadCycle<E, RE, TE>>[0], "createUploadUrl" | "remove"> & {
    readonly environmentId: EnvironmentId;
    readonly createUploadUrl: AtomCommand<
      { readonly environmentId: EnvironmentId; readonly input: AttachmentCreateUploadUrlInput },
      AttachmentCreateUploadUrlResult,
      E
    >;
    readonly remove: AtomCommand<
      { readonly environmentId: EnvironmentId; readonly input: AttachmentDeleteInput },
      unknown,
      RE
    >;
  },
) {
  return runCoreUploadCycle({
    ...input,
    createUploadUrl: unscopedCommand(input.createUploadUrl, input.environmentId),
    remove: unscopedCommand(input.remove, input.environmentId),
  });
}
