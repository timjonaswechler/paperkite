import {
  isListedThreadLineage,
  type ThreadId,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts";
import {
  foldSearchQuery,
  rankSearchItems,
  scoreThreadSearch,
  type ThreadSearchSubject,
} from "@t3tools/shared/paletteSearch";
const COMPOSER_THREAD_RESULT_LIMIT = 5;
export type ComposerThreadFields = Pick<OrchestrationV2ThreadShell, "id" | "title" | "lineage"> & {
  readonly archivedAt: string | null;
  readonly latestUserMessageAt: string | null;
};
export function matchComposerThreads<Shell extends ComposerThreadFields, Item>(
  input: {
    readonly shells: ReadonlyArray<Shell>;
    readonly excludeThreadId: ThreadId | null;
    readonly query: string;
    readonly now: number;
  },
  policy: {
    readonly include?: (shell: Shell) => boolean;
    readonly ownSideChatScope?: (shell: Shell) => boolean;
    readonly subject: (shell: Shell) => ThreadSearchSubject;
    readonly present: (shell: Shell, ownSideChat: boolean) => Item;
  },
): Item[] {
  const query = foldSearchQuery(input.query);
  if (query.length === 0) return [];
  // Closing an unused side chat deletes it, so only one with a message is offered.
  const isOwnSideChat = (shell: Shell) =>
    shell.lineage.sideChat === true &&
    (policy.ownSideChatScope?.(shell) ?? true) &&
    shell.lineage.parentThreadId === input.excludeThreadId &&
    shell.latestUserMessageAt !== null;
  const candidates = input.shells.filter(
    (shell) =>
      (policy.include?.(shell) ?? true) &&
      shell.id !== input.excludeThreadId &&
      shell.archivedAt === null &&
      (isListedThreadLineage(shell.lineage) || isOwnSideChat(shell)),
  );
  return rankSearchItems(candidates, (shell, options) =>
    scoreThreadSearch(query, policy.subject(shell), input.now, {
      ...options,
      picks: false,
    }),
  )
    .slice(0, COMPOSER_THREAD_RESULT_LIMIT)
    .map(({ item: shell }) => policy.present(shell, isOwnSideChat(shell)));
}
