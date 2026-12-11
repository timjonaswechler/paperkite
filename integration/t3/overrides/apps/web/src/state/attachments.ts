import { createAttachmentAtoms } from "@t3tools/client-runtime/single-server/state/attachments";
import { connectionAtomRuntime } from "../connection/runtime";

export const attachment = createAttachmentAtoms(connectionAtomRuntime);
