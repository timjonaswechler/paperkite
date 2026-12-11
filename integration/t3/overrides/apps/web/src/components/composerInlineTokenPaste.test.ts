import { threadChipCopyTarget } from "@t3tools/client-runtime/single-server/thread-reference";
import { ThreadId } from "@t3tools/contracts/single-server";
import { type ComposerContextClipboardFragment } from "@t3tools/contracts/single-server";
import {
  COMPOSER_CONTEXT_CLIPBOARD_MIME,
  encodeComposerContextFragment,
} from "@t3tools/shared/single-server/composerContextClipboard";
import { describe, expect, it } from "vite-plus/test";

import { importPastedComposerText } from "./composerInlineTokenPaste";

const thread = {
  threadId: ThreadId.make("thread-1"),
};
const clipboard = (data: Record<string, string>) => ({
  getData: (type: string) => data[type] ?? "",
});
const chip = (title: string) => `[${title}](t3-context://v1/thread/thread_thread-1)`;

/** Imports every record it is offered, as the composer does for a thread its agent can read. */
const importAll =
  (imported: Array<ComposerContextClipboardFragment>) =>
  (fragment: ComposerContextClipboardFragment) => {
    imported.push(fragment);
    return new Map(fragment.records.map((record) => [record.contextId, record.contextId]));
  };

describe("importPastedComposerText", () => {
  it("pastes a copied thread link back as the chip it was copied from", () => {
    const target = threadChipCopyTarget(thread, "Fix the login flow");
    const imported: Array<ComposerContextClipboardFragment> = [];
    const text = importPastedComposerText(
      clipboard({
        "text/plain": `See ${target.value}`,
        [COMPOSER_CONTEXT_CLIPBOARD_MIME]: encodeComposerContextFragment(target.fragment!)!,
      }),
      importAll(imported),
    );
    expect(text).toBe(`See ${chip("Fix the login flow")}`);
    expect(imported.map((fragment) => fragment.records)).toEqual([target.fragment!.records]);
  });

  it("makes a chip of a v3 link pasted without the clipboard format", () => {
    const text = importPastedComposerText(
      clipboard({ "text/plain": "[Login](t3-thread://v3/thread-1)" }),
      importAll([]),
    );
    expect(text).toBe(chip("Login"));
  });

  it("keeps a supported link when the composer cannot take the thread", () => {
    const pasted = "[Login](t3-thread://v3/thread-1)";
    const offered: Array<ComposerContextClipboardFragment> = [];
    expect(
      importPastedComposerText(clipboard({ "text/plain": pasted }), (fragment) => {
        offered.push(fragment);
        return new Map();
      }),
    ).toBe(pasted);
    expect(offered[0]?.records).toMatchObject([{ kind: "thread", threadId: "thread-1" }]);
  });

  it("does not reinterpret retired multi-server links as current thread references", () => {
    const imported: Array<ComposerContextClipboardFragment> = [];
    for (const pasted of [
      "[Login](t3-thread://v2/env-1/thread-1)",
      "https://app.t3.codes/threads/env-1/thread-1",
    ]) {
      expect(
        importPastedComposerText(clipboard({ "text/plain": pasted }), importAll(imported)),
      ).toBe(pasted);
    }
    expect(imported).toEqual([]);
  });

  it("imports CRLF and CR clipboard text with LF line breaks", () => {
    expect(
      importPastedComposerText(clipboard({ "text/plain": "x\r\n\r\ny\rz" }), () => new Map()),
    ).toBe("x\n\ny\nz");
  });
});
