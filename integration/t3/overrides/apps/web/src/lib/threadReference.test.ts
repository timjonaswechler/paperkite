import { ThreadId } from "@t3tools/contracts/single-server";
import { describe, expect, it } from "vite-plus/test";
import { localThreadLinkContextReferences, parseLocalThreadLinkHref } from "./localThreadLinks";
import { localThreadMarkdown, threadChipCopyTarget } from "./threadReference";
const origin = "https://paperkite.example";
const ref = { threadId: ThreadId.make("mcp:part/%2F #?()") };
describe("local thread references", () => {
  it("copies an exact ID-free URL and source-free v2 rich context", () => {
    const target = threadChipCopyTarget(ref, "Thread [one]", origin);
    expect(target.value).toBe(
      "https://paperkite.example/threads/mcp%3Apart%2F%252F%20%23%3F%28%29",
    );
    expect(parseLocalThreadLinkHref(target.value, origin)).toEqual(ref);
    expect(parseLocalThreadLinkHref(target.value, null)).toBeNull();
    expect(parseLocalThreadLinkHref(target.value, "https://other.example")).toBeNull();
    expect(target.fragment).toMatchObject({
      version: 2,
      records: [{ kind: "thread", threadId: "mcp:part/%2F #?()", title: "Thread one" }],
    });
    expect(JSON.stringify(target)).not.toMatch(/environmentId|source|stable-private-id/);
    expect(localThreadMarkdown(ref, "Thread [one]", origin)).toBe(
      "[Thread one](https://paperkite.example/threads/mcp%3Apart%2F%252F%20%23%3F%28%29)",
    );
    const pasted = localThreadLinkContextReferences(
      `See ${target.value}`,
      target.fragment!.records,
      origin,
      () => undefined,
    );
    expect(pasted.records).toEqual(target.fragment!.records);
    expect(pasted.text).toContain("See [Thread one](t3-context://v1/thread/");
    expect(pasted.text).not.toContain("https://");
  });
  it("decodes a plain local URL once, without a copied record or cached thread", () => {
    const pasted = localThreadLinkContextReferences(
      "[Encoded](https://paperkite.example/threads/mcp%253Apart%2Fchild)",
      [],
      origin,
      () => undefined,
    );
    expect(pasted.records).toMatchObject([{ threadId: "mcp%3Apart/child", title: "Encoded" }]);
    expect(pasted.text).toContain("[Encoded](t3-context://v1/thread/");
  });
  it("leaves foreign, legacy-qualified, refused, malformed and literal links untouched", () => {
    const href = "https://paperkite.example/threads/thread-1";
    for (const text of [
      "https://other.example/threads/thread-1",
      href + "/extra",
      href + "?machine=foreign",
      "https://paperkite.example/threads/old-server/thread-1",
      "https://paperkite.example/threads/bad%ZZ",
      "`" + href + "`",
      "```\n" + href + "\n```",
      "[" + href + "](https://other.example)",
    ])
      expect(localThreadLinkContextReferences(text, [], origin, () => undefined)).toEqual({
        text,
        records: [],
      });
    expect(localThreadLinkContextReferences(href, [], null, () => undefined)).toEqual({
      text: href,
      records: [],
    });
    expect(
      localThreadLinkContextReferences(
        href,
        [],
        origin,
        () => undefined,
        () => undefined,
      ),
    ).toEqual({ text: href, records: [] });
  });
});
