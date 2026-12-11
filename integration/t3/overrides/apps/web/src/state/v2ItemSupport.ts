import { useAtomValue } from "@effect/atom-react";
import {
  EMPTY_V2_ITEM_SUPPORT,
  resolveV2ItemSupport,
  v2ItemSupportEqual,
  type V2ItemSupport,
} from "@t3tools/client-runtime/single-server/state/item-support";
import { threadRef } from "@t3tools/client-runtime/single-server/references";
import { ThreadId, TurnItemId } from "@t3tools/contracts/single-server";
import * as Schema from "effect/Schema";
import { Atom } from "effect/reactivity";
import { threadDetails } from "./threads";

const decodeSupportKey = Schema.decodeUnknownSync(Schema.Tuple([ThreadId, TurnItemId]));
const support = Atom.family((key: string) => {
  const [threadId, itemId] = decodeSupportKey(JSON.parse(key));
  const ref = threadRef(threadId);
  let previous = EMPTY_V2_ITEM_SUPPORT;
  return Atom.make((get): V2ItemSupport => {
    const detail = get(threadDetails.threadAtom(ref));
    if (detail === null) return EMPTY_V2_ITEM_SUPPORT;
    const next = resolveV2ItemSupport(detail.projection, itemId);
    if (v2ItemSupportEqual(previous, next)) return previous;
    previous = next;
    return next;
  }).pipe(Atom.withLabel("web-v2-item-support:" + key));
});

export function useV2ItemSupport(input: {
  readonly sourceThreadId: ThreadId;
  readonly sourceItemId: TurnItemId;
}): V2ItemSupport {
  return useAtomValue(support(JSON.stringify([input.sourceThreadId, input.sourceItemId])));
}
