/**
 * Tag 0033's entry map, frozen: a year adjustment's Budget Profile and column, stored as two keys,
 * as one `budget` value. The Relocation inputs read it for a page opened before the upgrade, and
 * never change it to suit them. No imports: the migrator bundle reads this file.
 */

type Entry = Record<string, unknown>;

const isEntry = (v: unknown): v is Entry =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** An entry holding the key `profileId` and no `budget` gets `budget: { profileId, column }`,
 *  each value as stored (column null when it has none), and loses the two retired keys. Any
 *  other value comes back as it is, so the map run over its own output changes nothing. */
export function withGroupedBudget(entry: unknown): unknown {
  if (!isEntry(entry) || !("profileId" in entry) || "budget" in entry)
    return entry;
  const { profileId, budgetColumn, ...rest } = entry;
  return { ...rest, budget: { profileId, column: budgetColumn ?? null } };
}
