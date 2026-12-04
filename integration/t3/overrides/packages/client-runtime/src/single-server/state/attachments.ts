import { WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";
import type { ServerConnection } from "../connection.ts";
import { createRpcCommand } from "./runtime.ts";
export * from "../../core/attachments.ts";

export function createAttachmentAtoms<R, E>(runtime: Atom.AtomRuntime<ServerConnection | R, E>) {
  return {
    createUploadUrl: createRpcCommand(runtime, {
      label: "attachments:create-upload-url",
      tag: WS_METHODS.attachmentsCreateUploadUrl,
    }),
    remove: createRpcCommand(runtime, {
      label: "attachments:delete",
      tag: WS_METHODS.attachmentsDelete,
    }),
  };
}
