import type { ComposerThreadDraftState } from "../composerDraftStore";

/** Seeds apply before the first turn; after that only an explicit user pick overrides the thread. */
export function draftModelSelectionApplies(
  draft: Pick<ComposerThreadDraftState, "modelSelectionExplicit"> | null | undefined,
  threadStarted: boolean,
): boolean {
  return !threadStarted || draft?.modelSelectionExplicit === true;
}
