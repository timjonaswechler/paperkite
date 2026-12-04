import * as Equal from "effect/Equal";

/** Compare decoded DTOs without binding a reducer to one wire schema's opaque leaves. */
export function structuralEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (typeof left !== "object" || left === null || typeof right !== "object" || right === null)
    return false;
  if (Equal.isEqual(left) || Equal.isEqual(right)) return Equal.equals(left, right);
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => structuralEqual(value, right[index]))
    );
  }
  if (
    Object.getPrototypeOf(left) !== Object.prototype ||
    Object.getPrototypeOf(right) !== Object.prototype
  )
    return false;
  const before = left as Record<string, unknown>;
  const after = right as Record<string, unknown>;
  return (
    Object.keys(before).every((key) => structuralEqual(before[key], after[key])) &&
    Object.keys(after).every((key) => Object.hasOwn(before, key) || after[key] === undefined)
  );
}
