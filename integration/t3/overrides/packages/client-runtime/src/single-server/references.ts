import { ThreadId, ProjectId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import * as Option from "effect/Option";
import type { ThreadRef, ProjectRef } from "@t3tools/contracts/single-server";
export const threadRef = (threadId: ThreadId): ThreadRef => ({ threadId });
export const projectRef = (projectId: ProjectId): ProjectRef => ({ projectId });
export const threadKey = (ref: ThreadRef): ThreadId => ref.threadId;
export const projectKey = (ref: ProjectRef): ProjectId => ref.projectId;

const decodeThreadId = Schema.decodeUnknownOption(ThreadId);
const decodeProjectId = Schema.decodeUnknownOption(ProjectId);

/** Validates a fresh dictionary key as one literal ID; never splits a scoped key or normalizes it. */
export function parseThreadKey(raw: string): ThreadRef | null {
  const decoded = decodeThreadId(raw);
  return Option.isSome(decoded) && decoded.value === raw ? { threadId: decoded.value } : null;
}
/** Validates one literal project ID without decoding a namespace or migrating an older key. */
export function parseProjectKey(raw: string): ProjectRef | null {
  const decoded = decodeProjectId(raw);
  return Option.isSome(decoded) && decoded.value === raw ? { projectId: decoded.value } : null;
}
