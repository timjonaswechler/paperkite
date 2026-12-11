import type * as DateTime from "effect/DateTime";
import type * as Effect from "effect/Effect";

// Ownership and composer context belong to the wire entrypoint. Reducers carry these
// leaves unchanged; their projection/event pairing is specialized by each entrypoint.
export type ProjectionData<T> = T extends
  | string
  | number
  | boolean
  | bigint
  | symbol
  | null
  | undefined
  ? T
  : T extends DateTime.Utc
    ? T
    : T extends Effect.Effect<infer A, infer E, infer R>
      ? Effect.Effect<ProjectionData<A>, E, R>
      : T extends (...args: infer Args) => infer Result
        ? (...args: { [K in keyof Args]: ProjectionData<Args[K]> }) => ProjectionData<Result>
        : T extends ReadonlyMap<infer Key, infer Value>
          ? ReadonlyMap<Key, ProjectionData<Value>>
          : T extends ReadonlyArray<infer Item>
            ? T extends Array<unknown>
              ? Array<ProjectionData<Item>>
              : ReadonlyArray<ProjectionData<Item>>
            : T extends object
              ? string extends keyof T
                ? T
                : {
                    readonly [
                      K in keyof T as K extends "environmentId" | "remoteChild" | "linkedSender"
                        ? never
                        : K
                    ]: K extends "context" ? ContextLeaf<T[K]> : ProjectionData<T[K]>;
                  }
              : T;
type ContextLeaf<T> = T extends { readonly version: 1; readonly records: ReadonlyArray<unknown> }
  ? {
      readonly version: 1;
      readonly records: ReadonlyArray<unknown>;
      readonly guest?: { readonly text: string } | undefined;
    }
  : ProjectionData<T>;
