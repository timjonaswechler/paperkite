import type { EnvironmentId } from "@t3tools/contracts";
import * as Semaphore from "effect/Semaphore";
import { createAttachmentUploadRegistryCore } from "../core/attachmentUploads.ts";
export * from "../core/attachmentUploads.ts";

export function createAttachmentUploadRegistry<Request>(
  options: Omit<Parameters<typeof createAttachmentUploadRegistryCore<Request>>[0], "semaphore"> & {
    readonly environmentId: (request: Request) => EnvironmentId;
    readonly concurrencyPerEnvironment: number;
  },
) {
  const permits = new Map<EnvironmentId, Semaphore.Semaphore>();
  return createAttachmentUploadRegistryCore({
    ...options,
    semaphore: (request) => {
      const id = options.environmentId(request);
      let semaphore = permits.get(id);
      if (!semaphore) {
        semaphore = Semaphore.makeUnsafe(options.concurrencyPerEnvironment);
        permits.set(id, semaphore);
      }
      return semaphore;
    },
  });
}
