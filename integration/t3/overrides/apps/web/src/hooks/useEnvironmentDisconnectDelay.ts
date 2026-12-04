import { deadlineAfter } from "@t3tools/client-runtime/single-server/clock";
import { useState } from "react";
import { useDeadlinePassed } from "./useDeadline";
export function useServerStateHeldFor(state: string | null, delayMs: number) {
  const [held, setHeld] = useState(() => ({
    state,
    deadline: deadlineAfter(delayMs),
  }));
  if (held.state !== state)
    setHeld({
      state,
      deadline: deadlineAfter(delayMs),
    });
  const elapsed = useDeadlinePassed(state === null ? null : held.deadline);
  return state !== null && held.state === state && elapsed;
}
