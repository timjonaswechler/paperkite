import type { OrchestrationV2ThreadTranscript } from "@t3tools/contracts/single-server";
import { toKindScopedComposerContextId } from "@t3tools/shared/single-server/composerContextReferences";
import { threadTranscriptHeader } from "@t3tools/shared/single-server/threadTranscript";
import * as DateTime from "effect/DateTime";

export function threadContextAttachment(transcript: OrchestrationV2ThreadTranscript): File {
  const updatedAt = DateTime.formatIso(transcript.updatedAt);
  const name = toKindScopedComposerContextId("thread", `${transcript.threadId}:${updatedAt}`);
  const title = transcript.title.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 64) || "Thread";
  return new File(
    [
      threadTranscriptHeader(transcript),
      ...transcript.items.map((row) => `${JSON.stringify(row)}\n`),
    ],
    `${title}-${name.slice(-16)}.jsonl`,
    { type: "application/x-ndjson" },
  );
}
