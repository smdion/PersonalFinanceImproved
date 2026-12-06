/** A stored integer setting (a profile id, a budget column, a snapshot id)
 *  however it was stored: an integer, or the digit string an older
 *  PostgreSQL write left; `unset` when absent or not one. */
export function storedInteger<U>(raw: unknown, unset: U): number | U {
  if (typeof raw === "number" && Number.isInteger(raw)) return raw;
  if (typeof raw === "string" && /^\d+$/.test(raw)) return Number(raw);
  return unset;
}

/** A stored row id (a profile or snapshot id): storedInteger, and only a
 *  positive number an integer column holds (PostgreSQL int4); else `unset`. */
export function storedRowId<U>(raw: unknown, unset: U): number | U {
  const id = storedInteger(raw, null);
  return id !== null && id > 0 && id <= 2_147_483_647 ? id : unset;
}
