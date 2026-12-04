import { type ThreadRef } from "@t3tools/contracts/single-server";
import { threadKey as threadRefKey } from "@t3tools/client-runtime/single-server/references";
import { create } from "zustand";
import type { ToolCallDiffTarget } from "../diffPanelStore";

export const useDocumentComparisonStore = create<{
  byThreadKey: Record<string, ToolCallDiffTarget>;
  select: (ref: ThreadRef, target: ToolCallDiffTarget) => void;
}>((set) => ({
  byThreadKey: {},
  select: (ref, target) =>
    set((state) => ({
      byThreadKey: { ...state.byThreadKey, [threadRefKey(ref)]: target },
    })),
}));
