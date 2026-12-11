import { threadRef } from "@t3tools/client-runtime/single-server/references";
import type { ShellStatus } from "@t3tools/client-runtime/single-server/state/shell";
import type { ThreadState } from "@t3tools/client-runtime/single-server/state/threads";
import type { ThreadId, ThreadRef } from "@t3tools/contracts/single-server";
import * as Option from "effect/Option";
import type { DraftId } from "./composerDraftStore";

export type ThreadRouteTarget =
  | {
      kind: "server";
      threadRef: ThreadRef;
    }
  | {
      kind: "draft";
      draftId: DraftId;
    };

type DraftThreadRouteState = {
  threadId: ThreadId;
  promotedTo?: ThreadRef | null;
};

export type ThreadRouteRenderState = "loading" | "ready" | "missing" | "unreachable";

export function isThreadRouteSnapshotAuthoritative(
  status: ShellStatus | null | undefined,
): boolean {
  return status === "live";
}

export function resolveThreadRouteRenderState(input: {
  bootstrapComplete: boolean;
  serverThreadExists: boolean;
  serverThreadDeleted: boolean;
  unlistedThreadDetail: Pick<ThreadState, "status" | "error"> & {
    readonly data: Option.Option<{
      readonly thread: { readonly deletedAt: unknown; readonly archivedAt: unknown };
    }>;
  };
  draftThreadExists: boolean;
  /** The server cannot be reached, so its shell cannot become authoritative. */
  serverUnreachable?: boolean;
}): ThreadRouteRenderState {
  if (input.draftThreadExists || (input.serverThreadExists && !input.serverThreadDeleted)) {
    return "ready";
  }
  if (input.serverUnreachable) {
    return "unreachable";
  }
  if (!input.bootstrapComplete) {
    return "loading";
  }
  if (input.serverThreadExists || input.unlistedThreadDetail.status === "deleted") {
    return "missing";
  }
  // Shell membership can lag a new thread; its detail decides.
  const projection = Option.getOrNull(input.unlistedThreadDetail.data);
  if (projection === null) {
    return "loading";
  }
  return projection.thread.deletedAt !== null || projection.thread.archivedAt !== null
    ? "missing"
    : "ready";
}

export function buildThreadRouteParams(ref: ThreadRef): { threadId: ThreadId } {
  return { threadId: ref.threadId };
}

/** The router keeps reserved characters encoded in location.pathname. */
export function isThreadRoutePathname(pathname: string, ref: ThreadRef): boolean {
  const parts = pathname.replace(/\/$/, "").split("/");
  if (parts.length !== 3 || parts[0] !== "") return false;
  try {
    return parts[1] === "threads" && decodeURIComponent(parts[2]!) === ref.threadId;
  } catch {
    return false;
  }
}

export function buildDraftThreadRouteParams(draftId: DraftId): {
  draftId: DraftId;
} {
  return { draftId };
}

export function resolveThreadRouteRef(
  params: Partial<Record<"environmentId" | "threadId", string | undefined>>,
): ThreadRef | null {
  if (!params.threadId || params.environmentId !== undefined) {
    return null;
  }

  return threadRef(params.threadId as ThreadId);
}

export function resolveThreadRouteTarget(
  params: Partial<Record<"environmentId" | "threadId" | "draftId", string | undefined>>,
): ThreadRouteTarget | null {
  const threadRef = resolveThreadRouteRef(params);
  if (threadRef !== null) {
    return { kind: "server", threadRef };
  }

  if (params.threadId !== undefined || params.environmentId !== undefined || !params.draftId) {
    return null;
  }

  return {
    kind: "draft",
    draftId: params.draftId as DraftId,
  };
}

export function resolveActiveThreadRouteRef(
  target: ThreadRouteTarget | null,
  draftThread: DraftThreadRouteState | null,
  promotedDraftRedirect: ThreadRef | null = null,
): ThreadRef | null {
  if (target?.kind === "server") {
    return target.threadRef;
  }
  if (target?.kind !== "draft") {
    return null;
  }
  return draftThread?.promotedTo ?? promotedDraftRedirect;
}
