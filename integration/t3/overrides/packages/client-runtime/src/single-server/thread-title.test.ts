import { expect, it } from "vite-plus/test";
import { MessageId, ThreadId } from "@t3tools/contracts";
import { serializeAssistantCitation } from "@t3tools/shared/single-server/assistantCitations";
import {
  formatComposerContextReference,
  threadContextRecord,
} from "@t3tools/shared/single-server/composerContextReferences";
import { deriveThreadTitleSeed, threadTitleTextFromPrompt } from "./thread-title.ts";

it("uses product citation/context prose and model slugs, not encoded reference URLs, for titles", () => {
  const citation = serializeAssistantCitation({
    version: 2,
    threadId: ThreadId.make("raw/thread"),
    messageId: MessageId.make("response"),
    text: "quoted phrase",
    start: 0,
    end: 13,
    prefix: "",
    suffix: "",
  });
  const thread = formatComposerContextReference(
    threadContextRecord({ threadId: ThreadId.make("other") }, "Related work"),
  );
  expect(
    deriveThreadTitleSeed({
      text: `Use ${citation} ${thread} model:codex/gpt-5.4`,
      attachments: [],
    }),
  ).toBe("Use quoted phrase Related work gpt-5.4");
});

it("does not reinterpret legacy citations, and retains attachment/fallback priority", () => {
  const legacy = "[source](t3-citation://v1/foreign/thread/message?text=old)";
  expect(threadTitleTextFromPrompt(legacy)).toBe(legacy);
  expect(
    deriveThreadTitleSeed({
      text: " ",
      attachments: [{ type: "image", name: "scan.png" }],
      fallbackLabels: ["Panel"],
    }),
  ).toBe("Attached image");
  expect(
    deriveThreadTitleSeed({
      text: "",
      attachments: [{ type: "file", name: "notes.txt" }],
      fallbackLabels: ["Panel"],
    }),
  ).toBe("File: notes.txt");
  expect(
    deriveThreadTitleSeed({
      text: "",
      attachments: [],
      fallbackLabels: ["", "  Cafe\u0301  notes "],
    }),
  ).toBe("Café notes");
});
