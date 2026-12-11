import type { ProjectionData } from "./projectionData.ts";
import type { OrchestrationV2ThreadProjection as NativeOrchestrationV2ThreadProjection } from "@t3tools/contracts";
import * as Option from "effect/Option";

import { EMPTY_THREAD_HISTORY_META, type ThreadHistoryMeta } from "./threadHistoryMerge.ts";

export type ThreadStatus = "empty" | "cached" | "synchronizing" | "live" | "deleted";

export interface ThreadState<
  Projection extends OrchestrationV2ThreadProjection = OrchestrationV2ThreadProjection,
> {
  readonly data: Option.Option<Projection>;
  readonly status: ThreadStatus;
  readonly error: Option.Option<string>;
  /**
   * Errors here are thread/history-local and must not be promoted into the environment
   * disconnect path.
   */
  readonly history: ThreadHistoryMeta;
  /** The last server sequence `data` reflects, so readers can tell a write has landed without searching paged-out history. */
  readonly sequence: number;
}

export const EMPTY_THREAD_STATE: ThreadState = {
  data: Option.none(),
  status: "empty",
  error: Option.none(),
  history: EMPTY_THREAD_HISTORY_META,
  sequence: 0,
};

type OrchestrationV2ThreadProjection = ProjectionData<NativeOrchestrationV2ThreadProjection>;
