/**
 * resolveTaxParams parity / behaviour gate.
 *
 * It is not enough
 * to assert "engine-snapshot doesn't move" — that only exercises the case
 * where the calendar year, MAX(tax_brackets.taxYear) and the seeded
 * contribution_limits year are all the same, i.e. where the resolution
 * rewrite is a no-op. The cases below cover the year-resolution edges that
 * rewrite deliberately changes.
 */
import { describe, it, expect } from "vitest";
import {
  taxDataBrackets,
  taxDataLimits,
  taxDataWithholding,
} from "../../helpers/tax-data";
import {
  readWithholdingTables,
  resolvePaycheckTaxParams,
  resolveTaxParams,
  type TaxParamsRowSets,
} from "@/lib/pure/tax/resolve-tax-params";

// ---------------------------------------------------------------------------
// Fixtures — parsed from the real seed so the parity check is against real
// data, not a hand-typed copy.
// ---------------------------------------------------------------------------

// The 2025 and 2026 seed years: the cases below build any later year from 2026's rows.
const SEED_NEWEST = 2026;
const seedYears = <T extends { taxYear: number }>(rows: T[]) =>
  rows.filter((r) => r.taxYear <= SEED_NEWEST);

function parseLimits(): TaxParamsRowSets["contributionLimits"] {
  return seedYears(taxDataLimits());
}

function parseWithholding(): TaxParamsRowSets["withholdingBrackets"] {
  return seedYears(taxDataWithholding());
}

function parseBracketMaps(
  needle: "threshold" | "magiThreshold",
): { taxYear: number; filingStatus: string; brackets: unknown[] }[] {
  return seedYears(
    taxDataBrackets(needle === "magiThreshold" ? "irmaa" : "ltcg"),
  );
}

function seedRows(overrides: Partial<TaxParamsRowSets> = {}): TaxParamsRowSets {
  return {
    vintage: [
      { taxYear: 2025, version: 1 },
      { taxYear: 2026, version: 1 },
    ],
    contributionLimits: parseLimits(),
    withholdingBrackets: parseWithholding(),
    ltcgBrackets: parseBracketMaps(
      "threshold",
    ) as TaxParamsRowSets["ltcgBrackets"],
    irmaaBrackets: parseBracketMaps(
      "magiThreshold",
    ) as TaxParamsRowSets["irmaaBrackets"],
    fpl: [
      { taxYear: 2025, amounts: { "1": 15650, "2": 21150 } },
      { taxYear: 2026, amounts: { "1": 15650, "2": 21150 } },
    ],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. All-2026 parity — the resolver must reproduce the previous 4-table logic.
// ---------------------------------------------------------------------------

describe("resolveTaxParams — parity with pre-R43 resolution", () => {
  it("2026 (nearest) matches the MAX(tax_year) + filter logic", () => {
    const rows = seedRows();
    const r = resolveTaxParams(rows, 2026, { onMissing: "nearest" });

    // "today's" logic, inline:
    const latestBracketYear = Math.max(
      ...rows.withholdingBrackets.map((b) => b.taxYear),
    );
    expect(r.resolvedYear).toBe(latestBracketYear);

    const expectMfjFalse = rows.withholdingBrackets.find(
      (b) => b.taxYear === 2026 && b.filingStatus === "MFJ" && !b.w4Checkbox,
    )!.brackets;
    expect(r.withholdingBrackets!.MFJ!.false).toEqual(expectMfjFalse);

    const expectLimits: Record<string, number> = {};
    for (const l of rows.contributionLimits)
      if (l.taxYear === 2026) expectLimits[l.limitType] = Number(l.value);
    expect(r.limits).toEqual(expectLimits);

    const latestLtcgYear = Math.max(...rows.ltcgBrackets.map((b) => b.taxYear));
    const expectLtcg = Object.fromEntries(
      rows.ltcgBrackets
        .filter((b) => b.taxYear === latestLtcgYear)
        .map((b) => [b.filingStatus, b.brackets]),
    );
    expect(r.ltcgByStatus).toEqual(expectLtcg);
  });

  it("no requestedYear => newest year, same as MAX(tax_year)", () => {
    const r = resolveTaxParams(seedRows());
    expect(r.resolvedYear).toBe(2026);
  });
});

// ---------------------------------------------------------------------------
// 2. Drift window — brackets seeded ahead of contribution_limits.
// ---------------------------------------------------------------------------

describe("resolveTaxParams — Oct-Jan drift window (F2-4)", () => {
  const rows = seedRows({
    // pretend 2027 withholding brackets landed but limits/ltcg/irmaa did not
    withholdingBrackets: [
      ...parseWithholding(),
      {
        taxYear: 2027,
        filingStatus: "MFJ",
        w4Checkbox: false,
        brackets: [
          { threshold: 0, baseWithholding: 0, rate: 0 },
          { threshold: 20000, baseWithholding: 0, rate: 0.1 },
        ],
      },
    ],
  });

  it("requesting 2026 stays entirely on 2026 (no split vintage)", () => {
    const r = resolveTaxParams(rows, 2026, { onMissing: "nearest" });
    expect(r.resolvedYear).toBe(2026);
    // brackets, limits, ltcg all come from 2026 — not 2027 brackets + 2026 limits
    expect(r.withholdingBrackets!.MFJ!.false.length).toBe(8);
    expect(r.limits.standard_deduction_mfj).toBeGreaterThan(0);
  });

  // candidateYears() (and therefore every resolution, pinned or not) is
  // sourced from contribution_limits alone, not the union of all five
  // tables (see resolve-tax-params.ts's candidateYears docblock) — 2027 has
  // withholding-bracket rows but no contribution_limits row, so it is not
  // a selectable year at all. Requesting 2027 with onMissing "nearest"
  // degrades to the newest year that DOES have complete data (2026) for
  // every slice, brackets included — never a split vintage (2027 brackets
  // paired with 2026-or-undefined everything else), which is exactly the
  // "no split vintage" invariant the 2026 test above already enforces for
  // the exact-match case. requireLimit()'s callers (build-engine-payload.ts,
  // paycheck.ts, contributions.ts) depend on this: a year selectable at all
  // must have the limits they need, or they throw for every household —
  // not just the one an admin happened to be mid-edit on.
  it("requesting 2027 (nearest, no contribution_limits for 2027): falls back entirely to 2026, not a split vintage", () => {
    const r = resolveTaxParams(rows, 2027, { onMissing: "nearest" });
    expect(r.resolvedYear).toBe(2026);
    expect(r.withholdingBrackets!.MFJ!.false.length).toBe(8);
    expect(r.limits.standard_deduction_mfj).toBeGreaterThan(0);
  });

  // Previously, growLtcgBrackets was fed a taxDataYear
  // sourced from tax_brackets' own MAX(taxYear), independent of
  // ltcg_brackets' own MAX — so a tax_brackets-only year bump would
  // silently grow the OLDER LTCG thresholds as if they were the newer
  // vintage. Now there is one resolvedYear for every slice (and that year
  // is only ever one with complete contribution_limits data), so LTCG
  // never gets silently paired with a bracket vintage it doesn't have data
  // for.
  it("never pairs one year's LTCG brackets with another year's label (F2-3)", () => {
    const r = resolveTaxParams(rows, 2027, { onMissing: "nearest" });
    const ltcg2026 = resolveTaxParams(rows, 2026, {
      onMissing: "nearest",
    }).ltcgByStatus;
    // Both resolve to 2026 (2027 isn't a candidate year at all), so LTCG
    // is identical, not merely coincidentally equal — same resolvedYear.
    expect(r.resolvedYear).toBe(2026);
    expect(r.ltcgByStatus).toEqual(ltcg2026);
  });
});

// ---------------------------------------------------------------------------
// 3. Missing-slice / missing-year contract.
// ---------------------------------------------------------------------------

describe("resolveTaxParams — onMissing contract", () => {
  it('onMissing "throw" rejects a year with no data', () => {
    expect(() =>
      resolveTaxParams(seedRows(), 2030, { onMissing: "throw" }),
    ).toThrow(/no tax data for year 2030/);
  });

  it('onMissing "nearest" resolves down to the newest earlier year', () => {
    const r = resolveTaxParams(seedRows(), 2030, { onMissing: "nearest" });
    expect(r.resolvedYear).toBe(2026);
  });

  it('onMissing "nearest" below all years resolves to the oldest', () => {
    const r = resolveTaxParams(seedRows(), 2000, { onMissing: "nearest" });
    expect(r.resolvedYear).toBe(2025);
  });

  it('onMissing "null" returns null for a year with no data (paycheck)', () => {
    expect(
      resolveTaxParams(seedRows(), 2024, { onMissing: "null" }),
    ).toBeNull();
    // an exact hit still resolves normally
    expect(
      resolveTaxParams(seedRows(), 2026, { onMissing: "null" })?.resolvedYear,
    ).toBe(2026);
  });

  it("throws when there is no reference data at all", () => {
    const empty: TaxParamsRowSets = {
      vintage: [],
      contributionLimits: [],
      withholdingBrackets: [],
      ltcgBrackets: [],
      irmaaBrackets: [],
      fpl: [],
    };
    expect(() => resolveTaxParams(empty, 2026)).toThrow(
      /no tax reference data/,
    );
  });
});

describe("resolvePaycheckTaxParams — the paycheck's tax year", () => {
  it("with no year picked: the as-of year's, not the newest stored", () => {
    expect(resolvePaycheckTaxParams(seedRows(), 2025).resolvedYear).toBe(2025);
  });

  it("an as-of year past every stored year reads the newest before it", () => {
    expect(resolvePaycheckTaxParams(seedRows(), 2040).resolvedYear).toBe(2026);
  });

  it("an as-of year before every stored year reads the oldest", () => {
    expect(resolvePaycheckTaxParams(seedRows(), 2020).resolvedYear).toBe(2025);
  });

  it("a picked year reads its own tables, or none when none are stored", () => {
    expect(resolvePaycheckTaxParams(seedRows(), 2025, 2026)?.resolvedYear).toBe(
      2026,
    );
    expect(resolvePaycheckTaxParams(seedRows(), 2026, 2024)).toBeNull();
  });

  it("a year with limits but no withholding tables reads the newest earlier year's", () => {
    const rows = seedRows({
      withholdingBrackets: parseWithholding().filter((r) => r.taxYear < 2026),
    });
    expect(resolvePaycheckTaxParams(rows, 2026).sectionYears?.withholding).toBe(
      2025,
    );
    expect(
      resolvePaycheckTaxParams(rows, 2025, 2026)?.sectionYears?.withholding,
    ).toBe(2025);
  });
});

// ---------------------------------------------------------------------------
// 4. Numeric type preservation — a decimal string must not round-trip lossily.
// ---------------------------------------------------------------------------

describe("resolveTaxParams — value fidelity", () => {
  it("keeps 0.062 exactly (string input, PG-style)", () => {
    const rows = seedRows({
      contributionLimits: [
        { taxYear: 2026, limitType: "fica_ss_rate", value: "0.062000" },
      ],
      withholdingBrackets: [
        {
          taxYear: 2026,
          filingStatus: "MFJ",
          w4Checkbox: false,
          brackets: [{ threshold: 0, baseWithholding: 0, rate: 0 }],
        },
      ],
    });
    const r = resolveTaxParams(rows, 2026);
    expect(r.limits.fica_ss_rate).toBe(0.062);
  });

  it("accepts numeric input unchanged (SQLite-style)", () => {
    const rows = seedRows({
      contributionLimits: [
        { taxYear: 2026, limitType: "fica_ss_rate", value: 0.062 },
      ],
      withholdingBrackets: [
        {
          taxYear: 2026,
          filingStatus: "MFJ",
          w4Checkbox: false,
          brackets: [{ threshold: 0, baseWithholding: 0, rate: 0 }],
        },
      ],
    });
    expect(resolveTaxParams(rows, 2026).limits.fica_ss_rate).toBe(0.062);
  });
});

// ---------------------------------------------------------------------------
// 5. LTCG top bracket — threshold: null must survive verbatim.
// ---------------------------------------------------------------------------

describe("resolveTaxParams — LTCG top bracket", () => {
  it("preserves threshold: null (never coerces to 0)", () => {
    const r = resolveTaxParams(seedRows(), 2026);
    const mfj = r.ltcgByStatus!.MFJ;
    expect(mfj![mfj!.length - 1]!.threshold).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 6. Single vs HOH — both keys present even when equal.
// ---------------------------------------------------------------------------

describe("resolveTaxParams — filing-status keys", () => {
  it("keeps Single and HOH as distinct keys", () => {
    const r = resolveTaxParams(seedRows(), 2026);
    expect(Object.keys(r.irmaaByStatus!).sort()).toEqual([
      "HOH",
      "MFJ",
      "Single",
    ]);
    expect(r.withholdingBrackets!.HOH).toBeDefined();
    expect(r.withholdingBrackets!.Single).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// 7. Synthetic 2027 — structural invariants for the first year the mechanism
//    is the real source in prod (no seed, no golden baseline for it).
// ---------------------------------------------------------------------------

describe("resolveTaxParams — synthetic future year structural invariants", () => {
  const synthetic2027 = seedRows({
    vintage: [{ taxYear: 2027, version: 1 }],
    contributionLimits: parseLimits()
      .filter((l) => l.taxYear === 2026)
      .map((l) => ({ ...l, taxYear: 2027 })),
    withholdingBrackets: parseWithholding()
      .filter((b) => b.taxYear === 2026)
      .map((b) => ({ ...b, taxYear: 2027 })),
    ltcgBrackets: (
      parseBracketMaps("threshold") as TaxParamsRowSets["ltcgBrackets"]
    )
      .filter((b) => b.taxYear === 2026)
      .map((b) => ({ ...b, taxYear: 2027 })),
    irmaaBrackets: (
      parseBracketMaps("magiThreshold") as TaxParamsRowSets["irmaaBrackets"]
    )
      .filter((b) => b.taxYear === 2026)
      .map((b) => ({ ...b, taxYear: 2027 })),
    fpl: [{ taxYear: 2027, amounts: { "1": 16000 } }],
  });

  const r = resolveTaxParams(synthetic2027, 2027, { onMissing: "throw" });

  it("resolves to 2027", () => {
    expect(r.resolvedYear).toBe(2027);
  });

  it("every withholding row: 7 statutory rates in order", () => {
    for (const fs of ["MFJ", "Single", "HOH"] as const) {
      for (const cb of ["false", "true"] as const) {
        const b = r.withholdingBrackets![fs]![cb];
        expect(b.map((x) => x.rate)).toEqual([
          0, 0.1, 0.12, 0.22, 0.24, 0.32, 0.35, 0.37,
        ]);
      }
    }
  });

  it("every withholding row: thresholds strictly increase", () => {
    for (const fs of ["MFJ", "Single", "HOH"] as const) {
      const b = r.withholdingBrackets![fs]!.false;
      for (let i = 1; i < b.length; i++) {
        expect(b[i]!.threshold).toBeGreaterThan(b[i - 1]!.threshold);
      }
    }
  });

  it("every withholding row: baseWithholding forward-cascade holds", () => {
    for (const fs of ["MFJ", "Single", "HOH"] as const) {
      const b = r.withholdingBrackets![fs]!.false;
      for (let i = 1; i < b.length; i++) {
        const expected =
          b[i - 1]!.baseWithholding +
          b[i - 1]!.rate * (b[i]!.threshold - b[i - 1]!.threshold);
        expect(Math.abs(b[i]!.baseWithholding - expected)).toBeLessThan(0.5);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// 8. No vintage rows — old-backup restore path.
// ---------------------------------------------------------------------------

describe("resolveTaxParams — no tax_params rows (old-backup restore)", () => {
  it("resolves off the value tables' own MAX(tax_year), version 0", () => {
    const rows = seedRows({ vintage: [] });
    const r = resolveTaxParams(rows);
    expect(r.resolvedYear).toBe(2026);
    expect(r.version).toBe(0);
    // identical assembled output to the with-vintage case
    const withVintage = resolveTaxParams(seedRows());
    expect(r.limits).toEqual(withVintage.limits);
    expect(r.withholdingBrackets).toEqual(withVintage.withholdingBrackets);
  });
});

// ---------------------------------------------------------------------------
// Per-section years (sectionFallback — the retirement projection only).
// ---------------------------------------------------------------------------

describe("resolveTaxParams — sectionFallback", () => {
  // 2027 IRS limits published; 2027 withholding only partly entered (MFJ
  // only), no 2027 LTCG/IRMAA/FPL yet.
  const limits2027 = parseLimits()
    .filter((r) => r.taxYear === 2026)
    .map((r) => ({ ...r, taxYear: 2027 }));
  const mfjOnly2027 = parseWithholding()
    .filter((r) => r.taxYear === 2026 && r.filingStatus === "MFJ")
    .map((r) => ({ ...r, taxYear: 2027 }));
  const rows = seedRows({
    contributionLimits: [...parseLimits(), ...limits2027],
    withholdingBrackets: [...parseWithholding(), ...mfjOnly2027],
  });

  it("each section comes from its own newest complete year", () => {
    const r = resolveTaxParams(rows, 2027, { sectionFallback: true });
    expect(r.resolvedYear).toBe(2027);
    expect(r.sectionYears).toEqual({
      // MFJ-only 2027 is incomplete — a Single household would get [] tax.
      withholding: 2026,
      ltcg: 2026,
      irmaa: 2026,
      fpl: 2026,
    });
    expect(r.missing).toEqual([]);
    expect(r.withholdingBrackets?.Single?.false?.length).toBeGreaterThan(0);
    expect(r.irmaaByStatus).toBeDefined();
  });

  it("a profile pinned below every section year uses the oldest complete year", () => {
    const rows = seedRows({
      fpl: [{ taxYear: 2026, amounts: { "1": 15650 } }],
    });
    const r = resolveTaxParams(
      {
        ...rows,
        irmaaBrackets: rows.irmaaBrackets.filter((b) => b.taxYear === 2026),
      },
      2025,
      { sectionFallback: true },
    );
    expect(r.resolvedYear).toBe(2025);
    // Only 2026 FPL exists here: use it, don't fall to code.
    expect(r.sectionYears?.fpl).toBe(2026);
    expect(r.fplByHousehold).toEqual({ 1: 15650 });
    // Only 2026 IRMAA here too.
    expect(r.sectionYears?.irmaa).toBe(2026);
  });

  it("a table with no complete year is reported missing", () => {
    const r = resolveTaxParams(seedRows({ irmaaBrackets: [] }), 2026, {
      sectionFallback: true,
    });
    expect(r.sectionYears?.irmaa).toBeNull();
    expect(r.missing).toEqual(["irmaa"]);
    expect(r.irmaaByStatus).toBeUndefined();
  });

  it("without the option every section stays on the resolved year (savings, paycheck)", () => {
    const r = resolveTaxParams(rows, 2027, { onMissing: "nearest" });
    expect(r.resolvedYear).toBe(2027);
    expect(r.sectionYears).toBeUndefined();
    expect(r.missing).toBeUndefined();
    // Exact year: 2027 withholding is the MFJ-only partial set, LTCG none.
    expect(Object.keys(r.withholdingBrackets ?? {})).toEqual(["MFJ"]);
    expect(r.ltcgByStatus).toBeUndefined();
    expect(resolveTaxParams(rows, 2028, { onMissing: "null" })).toBeNull();
  });
});

describe("readWithholdingTables — the one reader of a stored table's rates", () => {
  const stored = taxDataWithholding();

  it("passes valid tables through as the same objects, with no note", () => {
    const { tables, rateNotes } = readWithholdingTables(stored);
    expect(tables.every((t, i) => t === stored[i])).toBe(true);
    expect(rateNotes).toEqual([]);
  });

  it("reads a negative rate as 0%, naming the table, and leaves the stored row alone", () => {
    const edited = stored.map((r) =>
      r.filingStatus === "HOH"
        ? {
            ...r,
            brackets: r.brackets.map((b, i) =>
              i === 2 ? { ...b, rate: -0.05 } : b,
            ),
          }
        : r,
    );
    const { tables, rateNotes, rateNotesOf } = readWithholdingTables(edited);
    const hoh = edited.filter((r) => r.filingStatus === "HOH");
    for (const row of hoh) {
      const read = tables[edited.indexOf(row)]!;
      expect(read.brackets[2]).toEqual({ ...row.brackets[2], rate: 0 });
      expect(read.brackets[1]).toBe(row.brackets[1]);
      expect(row.brackets[2]!.rate).toBe(-0.05);
    }
    // A reader names only the tables it used.
    const standardHoh = tables.find(
      (t) => t.filingStatus === "HOH" && !t.w4Checkbox,
    )!;
    const single = tables.find((t) => t.filingStatus === "Single")!;
    expect(rateNotesOf(new Set([single, standardHoh]))).toEqual([
      "The HOH withholding table (Tax Brackets) has a negative rate, read as 0%. Fix it in Settings → Reference Data.",
    ]);
    expect(rateNotesOf(new Set([single]))).toEqual([]);
    expect(rateNotes).toHaveLength(hoh.length);
    expect(rateNotes).toContain(
      "The HOH Step 2(c) withholding table (Tax Brackets) has a negative rate, read as 0%. Fix it in Settings → Reference Data.",
    );
    expect(rateNotes).toContain(
      "The HOH withholding table (Tax Brackets) has a negative rate, read as 0%. Fix it in Settings → Reference Data.",
    );
  });
});
