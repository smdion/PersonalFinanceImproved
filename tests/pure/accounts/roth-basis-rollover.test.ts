/**
 * Unit tests for roth-basis-rollover.ts's year-scoped Roth basis lifecycle.
 * This module previously had no test file at all despite touching finalized financial
 * records, per its own docblock's non-trivial edge-case behavior (never
 * dropping a locked-in basis figure back to "nothing entered").
 */
import { describe, it, expect } from "vitest";
import {
  selectCurrentRothBasisRow,
  buildCurrentRothBasisMap,
  computeRothBasisRollover,
  storedConversionLayers,
  type RothBasisRollupRow,
} from "@/lib/pure/accounts/roth-basis-rollover";
import { conversionBasisOf } from "@/lib/pure/accounts/early-access";

function row(overrides: Partial<RothBasisRollupRow>): RothBasisRollupRow {
  return {
    id: 1,
    performanceAccountId: 100,
    ownerPersonId: 1,
    year: 2025,
    contributionBasis: 10000,
    conversionBasis: 0,
    latestConversionYear: null,
    isFinalized: false,
    ...overrides,
  };
}

describe("selectCurrentRothBasisRow", () => {
  it("returns null for an empty history", () => {
    expect(selectCurrentRothBasisRow([])).toBeNull();
  });

  it("returns the single row when there's only one", () => {
    const r = row({ id: 1, year: 2025 });
    expect(selectCurrentRothBasisRow([r])).toEqual(r);
  });

  it("prefers the latest NON-finalized row when one exists, even if an older finalized row is more recent in the array", () => {
    const finalized2026 = row({ id: 1, year: 2026, isFinalized: true });
    const nonFinalized2025 = row({ id: 2, year: 2025, isFinalized: false });
    // The finalized row is chronologically LATER but must lose to the
    // non-finalized one -- "current" means the live, editable row, not
    // just the newest year.
    expect(
      selectCurrentRothBasisRow([finalized2026, nonFinalized2025]),
    ).toEqual(nonFinalized2025);
  });

  it("falls back to the latest FINALIZED row when every row is finalized (no successor was ever seeded)", () => {
    const older = row({ id: 1, year: 2024, isFinalized: true });
    const newer = row({ id: 2, year: 2025, isFinalized: true });
    // Never returns nothing just because the most recent finalize didn't
    // seed a successor -- that would silently drop a real, locked-in
    // basis figure back to "nothing entered" (the module's own docblock).
    expect(selectCurrentRothBasisRow([older, newer])).toEqual(newer);
  });

  it("ties on year among non-finalized rows resolve to SOME row, not a crash (reduce's first-wins-on-tie behavior)", () => {
    const a = row({ id: 1, year: 2025, isFinalized: false });
    const b = row({ id: 2, year: 2025, isFinalized: false });
    const result = selectCurrentRothBasisRow([a, b]);
    expect([a, b]).toContainEqual(result);
  });

  it("mixed history: multiple finalized years plus one non-finalized picks the non-finalized regardless of year ordering", () => {
    const rows = [
      row({ id: 1, year: 2022, isFinalized: true }),
      row({ id: 2, year: 2023, isFinalized: true }),
      row({ id: 3, year: 2024, isFinalized: false }),
      row({ id: 4, year: 2021, isFinalized: true }),
    ];
    expect(selectCurrentRothBasisRow(rows)?.id).toBe(3);
  });
});

describe("buildCurrentRothBasisMap", () => {
  it("returns an empty map for no rows", () => {
    expect(buildCurrentRothBasisMap([]).size).toBe(0);
  });

  it("selects the current row independently per (account, owner) pair", () => {
    const pairA = [
      row({
        id: 1,
        performanceAccountId: 100,
        ownerPersonId: 1,
        year: 2024,
        isFinalized: true,
      }),
      row({
        id: 2,
        performanceAccountId: 100,
        ownerPersonId: 1,
        year: 2025,
        isFinalized: false,
      }),
    ];
    const pairB = [
      row({
        id: 3,
        performanceAccountId: 200,
        ownerPersonId: 2,
        year: 2023,
        isFinalized: true,
      }),
    ];
    const map = buildCurrentRothBasisMap([...pairA, ...pairB]);
    expect(map.size).toBe(2);
    expect(map.get("100|1")?.id).toBe(2);
    expect(map.get("200|2")?.id).toBe(3);
  });

  it("a pair with no rows at all is simply absent from the map, not present with a null/zero entry", () => {
    const rows = [row({ id: 1, performanceAccountId: 100, ownerPersonId: 1 })];
    const map = buildCurrentRothBasisMap(rows);
    expect(map.has("999|999")).toBe(false);
  });
});

describe("storedConversionLayers", () => {
  const stored = (
    year: number,
    conversionBasis: number,
    latestConversionYear: number | null,
    extra: Partial<RothBasisRollupRow> = {},
  ) =>
    row({
      id: year,
      year,
      conversionBasis,
      latestConversionYear,
      isFinalized: year < 2027,
      ...extra,
    });
  const layersOf = (rows: RothBasisRollupRow[]) =>
    storedConversionLayers(rows, selectCurrentRothBasisRow(rows)!);

  // No year on record: dated at its row's year, the latest it can be, so its
  // clock runs no earlier than the real one.
  it("reads one row as one layer, at its latest conversion year or else its own", () => {
    expect(layersOf([stored(2027, 20_000, 2025)])).toEqual([
      { year: 2025, amount: 20_000 },
    ]);
    expect(layersOf([stored(2027, 4_000, null)])).toEqual([
      { year: 2027, amount: 4_000 },
    ]);
    expect(layersOf([stored(2027, 0, null)])).toEqual([]);
  });

  it("reads each year's rise as that year's conversion, oldest first", () => {
    const rows = [
      stored(2025, 20_000, 2025),
      stored(2022, 10_000, 2022),
      stored(2026, 20_000, 2025),
      stored(2023, 10_000, 2022),
      stored(2027, 26_000, 2027),
    ];
    expect(layersOf(rows)).toEqual([
      { year: 2022, amount: 10_000 },
      { year: 2025, amount: 10_000 },
      { year: 2027, amount: 6_000 },
    ]);
  });

  it("reads a fall as a draw from the oldest conversions (Reg. 1.408A-6 A-8)", () => {
    const rows = [
      stored(2022, 10_000, 2022),
      stored(2024, 20_000, 2024),
      stored(2025, 14_000, 2024),
      stored(2027, 19_000, 2027),
    ];
    expect(layersOf(rows)).toEqual([
      { year: 2022, amount: 4_000 },
      { year: 2024, amount: 10_000 },
      { year: 2027, amount: 5_000 },
    ]);
  });

  it("dates a rise no later than the current row's latest conversion, and joins that year's layer", () => {
    const rows = [
      stored(2022, 10_000, 2022),
      stored(2026, 15_000, 2026),
      stored(2027, 18_000, 2023),
    ];
    expect(layersOf(rows)).toEqual([
      { year: 2022, amount: 10_000 },
      { year: 2023, amount: 8_000 },
    ]);
  });

  it("reads a stored year that moves on with no rise as a hidden conversion: the whole total at that year", () => {
    // 2025 converted 8,000 and drew 8,000 of conversion basis: the total
    // stays 10,000, so the net can't say how much of it is 2025's.
    const rows = [
      stored(2022, 10_000, 2022),
      stored(2025, 10_000, 2025),
      stored(2027, 10_000, 2025),
    ];
    expect(layersOf(rows)).toEqual([{ year: 2025, amount: 10_000 }]);
    expect(
      layersOf([stored(2022, 10_000, 2022), stored(2027, 6_000, 2026)]),
    ).toEqual([{ year: 2026, amount: 6_000 }]);
  });

  it("reads a figure below zero as 0, as readStoredRothBasis does", () => {
    const rows = [
      stored(2022, 10_000, 2022),
      stored(2023, -500, 2022),
      stored(2027, 3_000, 2025),
    ];
    expect(layersOf(rows)).toEqual([{ year: 2025, amount: 3_000 }]);
  });

  it("reads only the current row's pair, up to its year, and sums to its total", () => {
    const current = stored(2026, 25_000, 2026, { isFinalized: false });
    const rows = [
      stored(2022, 10_000, 2022),
      current,
      stored(2027, 90_000, 2027, { isFinalized: true }),
      stored(2024, 70_000, 2024, { performanceAccountId: 200 }),
    ];
    const layers = storedConversionLayers(rows, current);
    expect(layers).toEqual([
      { year: 2022, amount: 10_000 },
      { year: 2026, amount: 15_000 },
    ]);
    expect(conversionBasisOf({ conversionLayers: layers })).toBe(
      current.conversionBasis,
    );
  });
});

describe("computeRothBasisRollover", () => {
  it("finalizes every row passed in, regardless of seeding outcome", () => {
    const rows = [
      row({ id: 1, performanceAccountId: 100, ownerPersonId: 1, year: 2025 }),
      row({ id: 2, performanceAccountId: 200, ownerPersonId: 2, year: 2025 }),
    ];
    const { idsToFinalize } = computeRothBasisRollover(rows, new Set());
    expect(idsToFinalize.sort()).toEqual([1, 2]);
  });

  it("seeds a next-year row for a pair with no existing successor", () => {
    const r = row({
      id: 1,
      performanceAccountId: 100,
      ownerPersonId: 1,
      year: 2025,
      contributionBasis: 15000,
      conversionBasis: 2500.5,
      latestConversionYear: 2023,
    });
    const { rowsToSeed } = computeRothBasisRollover(r ? [r] : [], new Set());
    expect(rowsToSeed).toHaveLength(1);
    expect(rowsToSeed[0]).toEqual({
      performanceAccountId: 100,
      ownerPersonId: 1,
      year: 2026,
      contributionBasis: "15000.00",
      conversionBasis: "2500.50",
      latestConversionYear: 2023,
    });
  });

  it("skips seeding for a pair that already has a next-year row (entered before finalize ran) — never overwrites it", () => {
    const r = row({
      id: 1,
      performanceAccountId: 100,
      ownerPersonId: 1,
      year: 2025,
    });
    const { rowsToSeed, idsToFinalize } = computeRothBasisRollover(
      [r],
      new Set(["100|1"]),
    );
    expect(rowsToSeed).toHaveLength(0);
    // Still finalizes the row itself even when skipping the seed.
    expect(idsToFinalize).toEqual([1]);
  });

  it("row-driven, not account-driven: a pair absent from rowsAtYear is never force-created at $0", () => {
    const { rowsToSeed } = computeRothBasisRollover([], new Set());
    expect(rowsToSeed).toHaveLength(0);
  });

  it("mixed batch: seeds only the pairs without an existing next-year row, finalizes all", () => {
    const rows = [
      row({ id: 1, performanceAccountId: 100, ownerPersonId: 1, year: 2025 }),
      row({ id: 2, performanceAccountId: 200, ownerPersonId: 2, year: 2025 }),
      row({ id: 3, performanceAccountId: 300, ownerPersonId: 3, year: 2025 }),
    ];
    const { idsToFinalize, rowsToSeed } = computeRothBasisRollover(
      rows,
      new Set(["200|2"]),
    );
    expect(idsToFinalize.sort()).toEqual([1, 2, 3]);
    expect(rowsToSeed.map((r) => r.performanceAccountId).sort()).toEqual([
      100, 300,
    ]);
  });
});
