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

/** A stored budget column index: storedInteger, and 0 or more; else `unset`. */
export function storedColumn<U>(raw: unknown, unset: U): number | U {
  const column = storedInteger(raw, null);
  return column !== null && column >= 0 ? column : unset;
}

/** A stored typed dollar amount (a number, or the decimal text a column or a
 *  text field holds): $0 or more, below what numeric(14,2) holds; else `unset`. */
export function storedAmount<U>(raw: unknown, unset: U): number | U {
  const amount =
    typeof raw === "string" && /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
  return typeof amount === "number" && amount >= 0 && amount < 1e12
    ? amount
    : unset;
}
