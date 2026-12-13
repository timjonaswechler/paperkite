import { useComposerDraftStore } from "../src/composerDraftStore";

// A browser worker can restore drafts from another fixture before this test mounts.
export function isolatedDrafts(): Disposable {
  const previous = useComposerDraftStore.getState();
  useComposerDraftStore.setState(useComposerDraftStore.getInitialState(), true);
  return { [Symbol.dispose]: () => useComposerDraftStore.setState(previous, true) };
}
