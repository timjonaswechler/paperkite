import type { ThreadId, ThreadRef } from "@t3tools/contracts/single-server";
import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";
import { matchComposerThreads, type ComposerThreadFields } from "../core/composerThreadItems.ts";
import { threadSearchSubject, type ThreadSearchShell } from "./state/thread-search.ts";
export type ComposerThreadCandidate = ThreadSearchShell & ComposerThreadFields;
export interface ComposerThreadItem {
  readonly id: string;
  readonly type: "thread";
  readonly thread: ThreadRef;
  readonly label: string;
  readonly description: string;
}
export function matchComposerThreadItems(
  input: {
    readonly shells: ReadonlyArray<ComposerThreadCandidate>;
    readonly excludeThreadId: ThreadId | null;
    readonly query: string;
    readonly now: number;
  },
  resolve: MFunctionType = mFallback,
): ComposerThreadItem[] {
  return matchComposerThreads(input, {
    subject: (shell) => threadSearchSubject(shell, null),
    present: (shell, ownSideChat) => ({
      id: `thread:${shell.id}`,
      type: "thread",
      thread: { threadId: shell.id },
      label: shell.title,
      description: ownSideChat
        ? resolve(msg("Side chat"))
        : resolve(msg("Thread", { $context: "noun, search result type" })),
    }),
  });
}
