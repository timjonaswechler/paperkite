import {
  sortPinnedThreadsByOrderKey as sortPinned,
  sortActiveThreadsByOrderKey as sortActive,
} from "../../core/threadSort.ts";
export * from "../../core/threadSort.ts";

export function sortPinnedThreadsByOrderKey<
  T extends {
    readonly id: string;
    readonly createdAt: string;
    readonly pinOrderKey?: string | null | undefined;
  },
>(threads: readonly T[]): T[] {
  return sortPinned(threads, (left, right) => left.id.localeCompare(right.id));
}
export function sortActiveThreadsByOrderKey<
  T extends {
    readonly id: string;
    readonly createdAt: string;
    readonly unsettledAt?: string | null | undefined;
    readonly activeOrderKey?: string | null | undefined;
  },
>(threads: readonly T[]): T[] {
  return sortActive(threads, (left, right) => left.id.localeCompare(right.id));
}
