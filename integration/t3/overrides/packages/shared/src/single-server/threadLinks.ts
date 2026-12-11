import { ThreadId } from "@t3tools/contracts";
import type { ThreadRef } from "@t3tools/contracts/single-server";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const THREAD_LINK_PROTOCOL = "t3-thread";
const PREFIX = `${THREAD_LINK_PROTOCOL}://v3/`;
const SEGMENT = "[A-Za-z0-9_%.!~*'()-]+";
const HREF = String.raw`t3-thread:\/\/v3\/[^\s<>]+|\/threads\/${SEGMENT}`;
const LABEL = String.raw`[^[\]\n]*`;
const OUTSIDE_CODE = new RegExp(
  [
    String.raw`\\[!-/:-@[-\`{-~]`,
    String.raw`(?<fence>(\`{3,}|~{3,})[\s\S]*?(?:\2|$))`,
    String.raw`(?<span>(\`+)[^\n]*?\4)`,
    String.raw`\[(?<label>${LABEL})\]\((?:<(?<angleHref>${HREF})>|(?<href>${HREF}))\)`,
    String.raw`\[${LABEL}\]\((?:<[^<>\n]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'))?\)`,
    String.raw`<(?<autolink>${HREF})>`,
    String.raw`(?<![A-Za-z0-9%/?#=&@+-])(?<bare>\/threads\/${SEGMENT})(?![\w%/?#-])`,
  ].join("|"),
  "g",
);
const decodeId = Schema.decodeUnknownOption(ThreadId);
export type ThreadLink = ThreadRef;
const segment = (id: string) =>
  encodeURIComponent(id).replace(
    /[.!~*'()]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export function hostedThreadLink(ref: ThreadRef, origin: string): string {
  return new URL(`/threads/${segment(ref.threadId)}`, origin).toString();
}

export function parseThreadLinkHref(href: string): ThreadLink | null {
  const encoded = href.startsWith(PREFIX)
    ? href.slice(PREFIX.length)
    : href.startsWith("/threads/")
      ? href.slice("/threads/".length)
      : null;
  if (encoded === null || encoded.length === 0 || /[/?#]/.test(encoded)) return null;
  try {
    const threadId = Option.getOrNull(decodeId(decodeURIComponent(encoded)));
    return threadId === null ? null : { threadId };
  } catch {
    return null;
  }
}

export function threadLinkCandidates(link: ThreadLink): ReadonlyArray<ThreadRef> {
  return [link];
}
const labelText = (label: string | undefined) =>
  label
    ?.replace(/[[\]\\\r\n]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
export function formatThreadLink(ref: ThreadLink, label?: string): string {
  const href = `${PREFIX}${segment(ref.threadId)}`;
  const clean = labelText(label);
  return clean ? `[${clean}](${href})` : `<${href}>`;
}
export function hasThreadLinks(markdown: string): boolean {
  return markdown.includes(PREFIX) || markdown.includes("/threads/");
}
export function threadLinkRefs(markdown: string): ReadonlyArray<ThreadRef> {
  const refs = new Map<ThreadId, ThreadRef>();
  replaceThreadLinks(markdown, (ref) => {
    refs.set(ref.threadId, ref);
    return undefined;
  });
  return [...refs.values()];
}
export function replaceThreadLinks(
  markdown: string,
  replace: (link: ThreadLink, label: string | undefined) => string | undefined,
): string {
  if (!hasThreadLinks(markdown)) return markdown;
  return markdown.replace(OUTSIDE_CODE, (source, ...args) => {
    const groups = args.at(-1) as Partial<
      Record<"angleHref" | "href" | "autolink" | "bare" | "label", string>
    >;
    const href = groups.angleHref ?? groups.href ?? groups.autolink ?? groups.bare;
    const link = href === undefined ? null : parseThreadLinkHref(href);
    return (link && replace(link, groups.label)) ?? source;
  });
}
