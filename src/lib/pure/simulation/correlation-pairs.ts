/**
 * What the stored asset-class correlation rows say: one reading of them, shared by the
 * correlation matrix, the Simulation's warnings and the correlation table.
 */

export type CorrelationRow = {
  classAId: number;
  classBId: number;
  correlation: number;
};

/** One value per distinct pair of two different `assetClasses` (the later row wins), the
 *  classes with a self-pair (ignored: the diagonal is 1) and the pairs whose rows disagreed.
 *  A row naming another class says nothing. */
export function resolveCorrelationPairs(
  assetClasses: readonly { id: number }[],
  correlations: readonly CorrelationRow[],
): {
  pairs: CorrelationRow[];
  selfPairs: number[];
  conflicts: [number, number][];
} {
  const ids = new Set(assetClasses.map((ac) => ac.id));
  const byPair = new Map<string, CorrelationRow>();
  const selfPairs = new Set<number>();
  const conflicts = new Map<string, [number, number]>();
  for (const c of correlations) {
    if (!ids.has(c.classAId) || !ids.has(c.classBId)) continue;
    if (c.classAId === c.classBId) {
      selfPairs.add(c.classAId);
      continue;
    }
    const low = Math.min(c.classAId, c.classBId);
    const high = Math.max(c.classAId, c.classBId);
    const key = `${low}-${high}`;
    const earlier = byPair.get(key);
    if (earlier && earlier.correlation !== c.correlation)
      conflicts.set(key, [low, high]);
    byPair.set(key, c);
  }
  return {
    pairs: [...byPair.values()],
    selfPairs: [...selfPairs],
    conflicts: [...conflicts.values()],
  };
}

/** The Simulation's notes on its correlations: pairs missing (read as 0), a class paired with
 *  itself, and a pair stored twice with different values. */
export function correlationWarnings(
  assetClasses: readonly { id: number; name: string }[],
  correlations: readonly CorrelationRow[],
): string[] {
  const { pairs, selfPairs, conflicts } = resolveCorrelationPairs(
    assetClasses,
    correlations,
  );
  const nameOf = (id: number) =>
    assetClasses.find((c) => c.id === id)?.name ?? String(id);
  const expectedPairs = (assetClasses.length * (assetClasses.length - 1)) / 2;
  const warnings: string[] = [];
  if (assetClasses.length > 1 && pairs.length < expectedPairs)
    warnings.push(
      `Missing ${expectedPairs - pairs.length} of ${expectedPairs} correlation pairs — missing pairs default to 0 (uncorrelated)`,
    );
  if (selfPairs.length > 0)
    warnings.push(
      `Ignored a correlation of ${selfPairs.map(nameOf).join(", ")} with itself — a class is always fully correlated with itself`,
    );
  for (const [a, b] of conflicts)
    warnings.push(
      `${nameOf(a)} and ${nameOf(b)} have two different correlations stored — the newer one is used`,
    );
  return warnings;
}

/** The correlation table's rows: the names of the classes that have a pair, and the value
 *  between two of them as the engine reads it (0 where no pair is stored). */
export function correlationTable(
  assetClasses: readonly { id: number; name: string }[],
  correlations: readonly CorrelationRow[],
): { names: string[]; between: (a: string, b: string) => number } {
  const nameOf = new Map(assetClasses.map((c) => [c.id, c.name]));
  const { pairs } = resolveCorrelationPairs(assetClasses, correlations);
  const values = new Map<string, number>();
  for (const p of pairs) {
    const a = nameOf.get(p.classAId)!;
    const b = nameOf.get(p.classBId)!;
    values.set(`${a}|${b}`, p.correlation);
    values.set(`${b}|${a}`, p.correlation);
  }
  const names = pairs.flatMap((p) => [
    nameOf.get(p.classAId)!,
    nameOf.get(p.classBId)!,
  ]);
  return {
    names: [...new Set(names)].sort(),
    between: (a, b) => values.get(`${a}|${b}`) ?? 0,
  };
}
