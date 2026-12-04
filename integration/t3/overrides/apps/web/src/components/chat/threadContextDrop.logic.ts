import { ThreadRef } from "@t3tools/contracts/single-server";
import { threadContextRecord } from "@t3tools/shared/single-server/composerContextReferences";
export type ThreadContextDropRef = ThreadRef & {
  readonly title?: string;
};
export function droppedThreadContextRecord(
  ref: ThreadContextDropRef,
  shell: {
    readonly title: string;
  } | null,
) {
  const title = ref.title ?? shell?.title;
  return title === undefined ? null : threadContextRecord(ref, title);
}
