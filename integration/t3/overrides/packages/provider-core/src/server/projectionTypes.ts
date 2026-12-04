export type PickVariantFields<Variant, Keys extends PropertyKey> = Variant extends unknown
  ? Pick<Variant, Extract<keyof Variant, Keys>>
  : never;

export type ReplaceFields<Record, Fields> = Record extends unknown
  ? Omit<Record, keyof Fields> & Fields
  : never;

export function replaceFields<Record extends object, Fields extends object>(
  record: Record,
  fields: Fields,
): ReplaceFields<Record, Fields>;
export function replaceFields(record: object, fields: object) {
  return { ...record, ...fields };
}
