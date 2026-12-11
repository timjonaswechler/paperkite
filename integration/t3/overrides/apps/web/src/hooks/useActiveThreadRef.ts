import type { ThreadRef } from "@t3tools/contracts/single-server";
import type { ThreadId } from "@t3tools/contracts/single-server";
import { threadRef as makeThreadRef } from "@t3tools/client-runtime/single-server/references";
import { useState } from "react";
function toThreadRef(threadId: ThreadId | null): ThreadRef | null {
  return threadId !== null ? makeThreadRef(threadId) : null;
}

/** Key by ids: streaming shell identity changes must not retrigger effects. */
export function useActiveThreadRef(
  thread:
    | {
        readonly id: ThreadId;
      }
    | null
    | undefined,
): ThreadRef | null {
  const threadId = thread?.id ?? null;
  const [ref, setRef] = useState(() => toThreadRef(threadId));
  if ((ref?.threadId ?? null) !== threadId) {
    const next = toThreadRef(threadId);
    setRef(next);
    return next;
  }
  return ref;
}
