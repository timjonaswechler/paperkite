import * as Semaphore from "effect/Semaphore";
import { createAttachmentUploadRegistryCore } from "../../core/attachmentUploads.ts";
export * from "../../core/attachmentUploads.ts";

export function createAttachmentUploadRegistry<Request>(
  options: Omit<Parameters<typeof createAttachmentUploadRegistryCore<Request>>[0], "semaphore"> & {
    readonly concurrency: number;
  },
) {
  const semaphore = Semaphore.makeUnsafe(options.concurrency);
  return createAttachmentUploadRegistryCore({ ...options, semaphore: () => semaphore });
}
