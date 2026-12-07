/** T with each key that can hold undefined made optional, and never undefined when present. */
type DefinedFields<T> = {
  [K in keyof T as undefined extends T[K] ? never : K]: T[K];
} & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<
    T[K],
    undefined
  >;
};

/**
 * The fields whose value is set. A key sent as undefined is left out, as a drizzle `.set()` leaves
 * it, so a check read over the stored row merged with these sees what the write keeps.
 */
export function definedFields<T extends object>(fields: T): DefinedFields<T>;
export function definedFields(fields: object): object {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  );
}
