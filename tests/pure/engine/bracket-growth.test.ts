import { describe, it, expect } from "vitest";
import type { EngineDecumulationYear } from "@/lib/pure/engine/types/index";
import {
  taxGrowthYears,
  taxGrowthFactor,
  growAmount,
  growWithholdingBrackets,
  growLtcgBrackets,
  growIrmaaBrackets,
  taxTableYears,
  yearTaxRates,
} from "@/lib/pure/engine/bracket-growth";
import {
  estimateEffectiveTaxRate,
  computeTaxableSS,
} from "@/lib/pure/engine/tax-estimation";
import { computeLtcgTax } from "@/lib/pure/tax/ltcg";
import type { IrmaaBracketTable } from "@/lib/config/irmaa-tables";
import { NIIT_THRESHOLDS } from "@/lib/config/niit";
import { computeNiit } from "@/lib/pure/tax/niit";
import {
  TEST_BRACKETS,
  makeAccumulationDefaults,
  MFJ_2025_SCHEDULE,
} from "../fixtures/engine-fixtures";
import { calculateProjection } from "@/lib/pure/engine";
import type { ProjectionInput } from "@/lib/pure/engine/types";
import { capsFromBaseLimits, withCapsAge } from "../../helpers/irs-limit-caps";
import { shippedTaxTables } from "../../helpers/tax-data";
import { onePerson } from "../../fixtures/engine-people";
import { engineInput, type FixtureInput } from "../fixtures/engine-input";

/** The shipped 2026 tables these tests grow. */
const SHIPPED = shippedTaxTables(2026);
const LTCG_BRACKETS = SHIPPED.ltcgBrackets;
const IRMAA_BRACKETS = SHIPPED.irmaaBrackets;
const DATA_YEAR = 2026;
/** Fictional IRMAA tiers for the end-to-end growth tests below (fixed, so
 *  yearly data never moves their household across a tier). */
const tiers = (t: number[], s: number[]) =>
  t.map((magiThreshold, i) => ({ magiThreshold, annualSurcharge: s[i]! }));
const MECH_SURCHARGES = [1056, 2640, 4224, 5808, 6924];
const IRMAA_MECHANISM_BRACKETS = {
  MFJ: tiers([206000, 258000, 322000, 386000, 750000], MECH_SURCHARGES),
  Single: tiers([103000, 129000, 161000, 193000, 375000], MECH_SURCHARGES),
  HOH: tiers([103000, 129000, 161000, 193000, 375000], MECH_SURCHARGES),
};

describe("taxGrowthYears", () => {
  it("is 0 when year equals taxDataYear", () => {
    expect(taxGrowthYears(2026, 2026)).toBe(0);
  });

  it("is 0 (clamped) when year is before taxDataYear", () => {
    expect(taxGrowthYears(2020, 2026)).toBe(0);
  });

  it("grows with the gap between year and taxDataYear", () => {
    expect(taxGrowthYears(2044, 2026)).toBe(18);
  });

  it("is 0 when taxDataYear is undefined — treat as already current", () => {
    expect(taxGrowthYears(2044, undefined)).toBe(0);
  });
});

describe("taxGrowthFactor", () => {
  it("is exactly 1.0 (no-op) at yearIndex 0 — must not change today's numbers", () => {
    expect(taxGrowthFactor(2026, 2026, 0.03)).toBe(1);
  });

  it("compounds by (1+inflationRate)^years", () => {
    expect(taxGrowthFactor(2044, 2026, 0.03)).toBeCloseTo(
      Math.pow(1.03, 18),
      10,
    );
  });

  it("is 1.0 when inflationRate is 0, at any year gap", () => {
    expect(taxGrowthFactor(2066, 2026, 0)).toBe(1);
  });
});

describe("growAmount", () => {
  it("returns undefined when base is undefined — matches existing 'undefined ⇒ omitted' convention", () => {
    expect(growAmount(undefined, 1.5)).toBeUndefined();
  });

  it("is a no-op at growthFactor 1", () => {
    expect(growAmount(32200, 1)).toBe(32200);
  });

  it("scales linearly", () => {
    expect(growAmount(32200, 1.5)).toBeCloseTo(48300, 5);
  });
});

describe("growWithholdingBrackets", () => {
  it("is a no-op at growthFactor 1 — must not change today's numbers", () => {
    expect(growWithholdingBrackets(TEST_BRACKETS, 1)).toEqual(TEST_BRACKETS);
  });

  it("scales both threshold and baseWithholding by the identical factor", () => {
    const grown = growWithholdingBrackets(TEST_BRACKETS, 1.5);
    for (let i = 0; i < TEST_BRACKETS.length; i++) {
      expect(grown[i]!.threshold).toBeCloseTo(
        TEST_BRACKETS[i]!.threshold * 1.5,
        5,
      );
      expect(grown[i]!.baseWithholding).toBeCloseTo(
        TEST_BRACKETS[i]!.baseWithholding * 1.5,
        5,
      );
      expect(grown[i]!.rate).toBe(TEST_BRACKETS[i]!.rate); // rate never scales
    }
  });

  // The specific correctness risk this module's docblock calls out:
  // tax(k·x) = k·tax(x) for a uniformly-scaled schedule. Proven here by
  // actually computing tax at a grown bracket table and confirming it
  // matches k times the tax at the base table — not just asserting the
  // formula, executing it.
  it("preserves tax(k·x) = k·tax(x): tax computed against the grown table at k·income equals k times tax computed against the base table at income", () => {
    const k = 2.5;
    const grown = growWithholdingBrackets(TEST_BRACKETS, k);
    for (const income of [10000, 50000, 100000, 250000, 500000]) {
      const baseTax = estimateEffectiveTaxRate(income, TEST_BRACKETS) * income;
      const grownTax =
        estimateEffectiveTaxRate(income * k, grown) * (income * k);
      expect(grownTax).toBeCloseTo(baseTax * k, 2);
    }
  });

  it("preserves the same identity even with a standardDeduction applied, when the deduction is grown by the SAME factor (the coupling this fix depends on)", () => {
    const k = 1.75;
    const standardDeduction = 32200;
    const grown = growWithholdingBrackets(TEST_BRACKETS, k);
    const grownStandardDeduction = growAmount(standardDeduction, k)!;
    for (const income of [40000, 80000, 150000, 300000]) {
      const baseTax =
        estimateEffectiveTaxRate(income, TEST_BRACKETS, 1, standardDeduction) *
        income;
      const grownTax =
        estimateEffectiveTaxRate(income * k, grown, 1, grownStandardDeduction) *
        (income * k);
      expect(grownTax).toBeCloseTo(baseTax * k, 2);
    }
  });

  it("desyncs (fails the identity) when standardDeduction is NOT grown by the same factor — guards against ever re-introducing this bug", () => {
    const k = 1.75;
    const standardDeduction = 32200;
    const grown = growWithholdingBrackets(TEST_BRACKETS, k);
    const income = 80000;
    const baseTax =
      estimateEffectiveTaxRate(income, TEST_BRACKETS, 1, standardDeduction) *
      income;
    // Deliberately using the UNGROWN standardDeduction against the GROWN
    // brackets -- the mistake this test exists to catch if ever repeated.
    const desyncedTax =
      estimateEffectiveTaxRate(income * k, grown, 1, standardDeduction) *
      (income * k);
    expect(desyncedTax).not.toBeCloseTo(baseTax * k, 2);
  });
});

describe("growLtcgBrackets", () => {
  const DB_BRACKETS = {
    MFJ: [
      { threshold: 98900, rate: 0 },
      { threshold: 613700, rate: 0.15 },
      { threshold: null, rate: 0.2 }, // DB convention: null = top/Infinity bracket
    ],
  };

  it("is a no-op at growthFactor 1", () => {
    expect(growLtcgBrackets(DB_BRACKETS, 1)).toEqual(DB_BRACKETS);
  });

  it("scales every real threshold by the growth factor", () => {
    const grown = growLtcgBrackets(DB_BRACKETS, 1.5);
    expect(grown.MFJ![0]!.threshold).toBeCloseTo(98900 * 1.5, 5);
    expect(grown.MFJ![1]!.threshold).toBeCloseTo(613700 * 1.5, 5);
    expect(grown.MFJ![0]!.rate).toBe(0); // rate never scales
  });

  it("leaves a null threshold (the top bracket) as null, not 0 — the specific bug this exists to guard against (null * k coerces to 0 in JS)", () => {
    const grown = growLtcgBrackets(DB_BRACKETS, 1.5);
    expect(grown.MFJ![2]!.threshold).toBeNull();
  });

  it("grows the shipped table, keeping its open top bracket null", () => {
    const grown = growLtcgBrackets(LTCG_BRACKETS, 1.5);
    expect(grown.MFJ![0]!.threshold).toBeCloseTo(
      LTCG_BRACKETS.MFJ![0]!.threshold! * 1.5,
      5,
    );
    expect(grown.MFJ![2]!.threshold).toBeNull();
  });

  it("maps over every filing-status key, not just one", () => {
    const grown = growLtcgBrackets(LTCG_BRACKETS, 1.5);
    expect(Object.keys(grown).sort()).toEqual(["HOH", "MFJ", "Single"]);
  });

  // The specific correctness risk: unlike ordinary brackets, LTCG tax has
  // no baseWithholding-style cumulative shortcut, but computeLtcgTax DOES
  // take two income arguments (ordinary income AND capital gains) that
  // both need to scale together with the grown thresholds. Proven here by
  // actually computing tax, not just asserting the formula holds.
  it("preserves computeLtcgTax(k·ordinary, k·gains) = k·computeLtcgTax(ordinary, gains) when both incomes AND thresholds scale together", () => {
    const k = 2.5;
    const grown = growLtcgBrackets(DB_BRACKETS, k);
    for (const [ordinary, gains] of [
      [0, 50000],
      [80000, 30000],
      [98900, 20000], // exactly at the 0% ceiling
      [500000, 200000], // spans 0%/15%/20%
    ]) {
      const baseTax = computeLtcgTax(ordinary!, gains!, "MFJ", DB_BRACKETS);
      const grownTax = computeLtcgTax(ordinary! * k, gains! * k, "MFJ", grown);
      expect(grownTax).toBeCloseTo(baseTax * k, 2);
    }
  });
});

// Regression guard: NIIT's MAGI threshold and
// Social Security's provisional-income taxation thresholds are genuinely
// flat NOMINAL by law and must NEVER be grown by this module or anything
// that consumes it. Neither function below takes a year/growth-related
// parameter at all — structurally can't be affected by bracket-growth.ts
// — this test exists so that guarantee stays explicit and visible, not
// just true by omission.
describe("NIIT and Social Security taxation thresholds stay untouched by bracket growth", () => {
  it("NIIT_THRESHOLDS are still the flat nominal law values", () => {
    expect(NIIT_THRESHOLDS.MFJ).toBe(250000);
    expect(NIIT_THRESHOLDS.Single).toBe(200000);
    expect(NIIT_THRESHOLDS.HOH).toBe(200000);
  });

  it("computeNiit takes no year/growth parameter — same result regardless of how far in the future it's called for", () => {
    expect(computeNiit(300000, 80000, "MFJ")).toBe(1900);
  });

  it("computeTaxableSS's signature has no year/growth parameter to accidentally wire growth into", () => {
    expect(computeTaxableSS.length).toBeLessThanOrEqual(4);
    expect(computeTaxableSS(30000, 80000, "MFJ")).toBeGreaterThan(0);
  });
});

// End-to-end wiring regression guard: every
// UNIT test above exercises the helpers in isolation, and every OTHER
// engine test in this suite leaves `taxDataYear` undefined (growth is a
// no-op for all of them) -- meaning if someone later "cleans up" one of
// the five splice points in decumulation-year.ts back to the raw
// `taxRates` object, the entire rest of the suite stays green and the
// household silently gets pre-fix (frozen-bracket) numbers again. This
// runs the REAL engine end-to-end with taxDataYear set in the past and
// asserts the grown number, the one thing a unit test of the helpers
// alone can't prove.
const AS_OF = new Date("2025-03-07");

function makeInput(
  overrides: {
    taxDataYear?: number;
    taxBracketsYear?: number;
    inflationRate?: number;
  } = {},
): ProjectionInput {
  return engineInput(
    withCapsAge<FixtureInput>({
      budgetContributionLines: 0,
      accumulationDefaults: makeAccumulationDefaults({
        contributionRate: 0.2,
        accountSplits: {
          "401k": 0.7,
          "403b": 0,
          hsa: 0.05,
          ira: 0.05,
          brokerage: 0.2,
        },
        taxSplits: { "401k": 0.9, ira: 1.0 },
      }),
      decumulationDefaults: {
        withdrawalRate: 0.04,
        withdrawalRoutingMode: "bracket_filling",
        withdrawalOrder: ["401k", "403b", "ira", "brokerage", "hsa"],
        withdrawalSplits: {
          "401k": 0.35,
          "403b": 0,
          ira: 0.25,
          brokerage: 0.3,
          hsa: 0.1,
        },
        withdrawalTaxPreference: { "401k": "traditional", ira: "traditional" },
        distributionTaxRates: {
          rothBracketOverlay: true,
          ...shippedTaxTables(),
          traditionalFallbackRate: 0.22,
          roth: 0,
          hsa: 0,
          brokerage: 0.15,
          rothBracketTarget: 0.12,
          taxBrackets: MFJ_2025_SCHEDULE,
          standardDeduction: 32200,
          enableRothConversions: false,
          taxDataYear: overrides.taxDataYear,
          taxBracketsYear: overrides.taxBracketsYear,
        },
      },
      accumulationOverrides: [],
      decumulationOverrides: [],
      currentAge: 60,
      people: onePerson(AS_OF.getFullYear() - 60),
      retirementYear: AS_OF.getFullYear() + 0,
      projectionEndYear: AS_OF.getFullYear() + 15,
      currentSalary: 0,
      salaryGrowthRate: 0.03,
      salaryCap: null,
      salaryOverrides: [],
      budgetOverrides: [],
      irsLimitCaps: capsFromBaseLimits({
        baseLimits: {
          "401k": 23500,
          "403b": 23500,
          hsa: 4300,
          ira: 7000,
          brokerage: 0,
        },
        catchupLimits: {
          "401k": 7500,
          ira: 1000,
          hsa: 1000,
          "401k_super": 11250,
        },
        currentAge: 60,
      }),
      limitGrowthRate: 0.02,

      employerMatchRateByCategory: {
        "401k": 0.03,
        "403b": 0,
        hsa: 0,
        ira: 0,
        brokerage: 0,
      },
      startingBalances: {
        preTax: 1600000,
        taxFree: 80000,
        afterTax: 150000,
        afterTaxBasis: 100000,
        hsa: 20000,
      },
      startingAccountBalances: {
        "401k": {
          structure: "roth_traditional",
          traditional: 1400000,
          roth: 80000,
        },
        "403b": { structure: "roth_traditional", traditional: 0, roth: 0 },
        hsa: { structure: "single_bucket", balance: 20000 },
        ira: { structure: "roth_traditional", traditional: 200000, roth: 0 },
        brokerage: {
          structure: "basis_tracking",
          balance: 150000,
          basis: 100000,
        },
      },
      annualExpenses: 90000,
      decumulationAnnualExpenses: 90000,
      inflationRate: overrides.inflationRate ?? 0.03,
      returnRates: [{ label: "6%", rate: 0.06 }],
      birthYear: 1965,
      socialSecurityAnnual: 0,
      ssStartAge: 67,
      asOfDate: AS_OF,
      filingStatus: "MFJ",
    }),
  );
}

describe("end-to-end: bracketRoom.traditionalCap actually grows through the real engine", () => {
  it("equals the base cap unchanged when taxDataYear is undefined (pre-fix behavior preserved)", () => {
    const result = calculateProjection(makeInput({ taxDataYear: undefined }));
    const firstDecumYear = result.projectionByYear.find(
      (y) => y.phase === "decumulation",
    )!;
    // rothBracketTarget 0.12 against MFJ_2025_SCHEDULE + $32,200 SD,
    // ungrown: incomeCapForMarginalRate(0.12) finds the 22% bracket's
    // threshold (96,950). Asserted structurally: the cap must be IDENTICAL
    // across both years below when taxDataYear is unset.
    const laterYear = result.projectionByYear.find(
      (y): y is EngineDecumulationYear =>
        y.phase === "decumulation" && y.year === firstDecumYear.year + 10,
    )!;
    expect(laterYear.bracketRoom?.traditionalCap).toBeCloseTo(
      firstDecumYear.bracketRoom!.traditionalCap,
      2,
    );
  });

  it("grows bracketRoom.traditionalCap by (1+inflationRate)^(year - taxDataYear) when taxDataYear is set — the actual regression this test exists to catch", () => {
    const inflationRate = 0.03;
    const baseResult = calculateProjection(
      makeInput({ taxDataYear: undefined, inflationRate }),
    );
    const baseCap = baseResult.projectionByYear.find(
      (y) => y.phase === "decumulation",
    )!.bracketRoom!.traditionalCap;

    const firstDecumYearCalendarYear = baseResult.projectionByYear.find(
      (y) => y.phase === "decumulation",
    )!.year;
    const taxDataYear = firstDecumYearCalendarYear - 10; // tax data is 10 years stale
    const grownResult = calculateProjection(
      makeInput({ taxDataYear, inflationRate }),
    );
    const grownYear = grownResult.projectionByYear.find(
      (y) => y.phase === "decumulation",
    )!;
    const expectedCap = baseCap * Math.pow(1 + inflationRate, 10);
    expect(grownYear.bracketRoom?.traditionalCap).toBeCloseTo(expectedCap, 0);
    // And it keeps growing further into the projection, not just a one-time bump.
    const laterGrownYear = grownResult.projectionByYear.find(
      (y): y is EngineDecumulationYear =>
        y.phase === "decumulation" && y.year === grownYear.year + 5,
    )!;
    expect(laterGrownYear.bracketRoom!.traditionalCap).toBeGreaterThan(
      grownYear.bracketRoom!.traditionalCap,
    );
  });
});

// Phase 2 end-to-end wiring guard (2026-08-31) — same reasoning as the
// bracketRoom.traditionalCap guard above, for LTCG brackets specifically.
// Verified live against real production data first (a small-Traditional,
// large-brokerage household): growing the LTCG threshold moved
// discretionary brokerage draws that used to spill into the 15% bracket
// every year into the free 0% tier instead, dropping real tax cost to $0
// in later years — this fixture reproduces that same shape in miniature.
function makeLtcgHeavyInput(
  taxDataYear?: number,
  rothConversionOverrides: {
    enableRothConversions?: boolean;
    rothConversionTarget?: number;
  } = {},
  afterTaxBasis = 500000,
  preTax = 200000,
): ProjectionInput {
  return engineInput(
    withCapsAge<FixtureInput>({
      budgetContributionLines: 0,
      accumulationDefaults: makeAccumulationDefaults({
        contributionRate: 0.2,
        accountSplits: {
          "401k": 0.2,
          "403b": 0,
          hsa: 0.05,
          ira: 0.05,
          brokerage: 0.7,
        },
        taxSplits: { "401k": 0.9, ira: 1.0 },
      }),
      decumulationDefaults: {
        withdrawalRate: 0.04,
        withdrawalRoutingMode: "bracket_filling",
        withdrawalOrder: ["401k", "403b", "ira", "brokerage", "hsa"],
        withdrawalSplits: {
          "401k": 0.35,
          "403b": 0,
          ira: 0.25,
          brokerage: 0.3,
          hsa: 0.1,
        },
        withdrawalTaxPreference: { "401k": "traditional", ira: "traditional" },
        distributionTaxRates: {
          rothBracketOverlay: true,
          ...shippedTaxTables(),
          traditionalFallbackRate: 0.1,
          roth: 0,
          hsa: 0,
          brokerage: 0.15,
          rothBracketTarget: 0.1, // small target -> lots of discretionary need
          taxBrackets: MFJ_2025_SCHEDULE,
          standardDeduction: 32200,
          enableRothConversions:
            rothConversionOverrides.enableRothConversions ?? false,
          rothConversionTarget: rothConversionOverrides.rothConversionTarget,
          taxDataYear,
          // The LTCG table as database data from the same (stale) year — the
          // built-in table would grow from its own year instead.
          ltcgBrackets: LTCG_BRACKETS,
          ltcgBracketsYear: taxDataYear,
        },
      },
      accumulationOverrides: [],
      decumulationOverrides: [],
      currentAge: 60,
      people: onePerson(AS_OF.getFullYear() - 60),
      retirementYear: AS_OF.getFullYear() + 0,
      projectionEndYear: AS_OF.getFullYear() + 20,
      currentSalary: 0,
      salaryGrowthRate: 0.03,
      salaryCap: null,
      salaryOverrides: [],
      budgetOverrides: [],
      irsLimitCaps: capsFromBaseLimits({
        baseLimits: {
          "401k": 23500,
          "403b": 23500,
          hsa: 4300,
          ira: 7000,
          brokerage: 0,
        },
        catchupLimits: {
          "401k": 7500,
          ira: 1000,
          hsa: 1000,
          "401k_super": 11250,
        },
        currentAge: 60,
      }),
      limitGrowthRate: 0.02,

      employerMatchRateByCategory: {
        "401k": 0.03,
        "403b": 0,
        hsa: 0,
        ira: 0,
        brokerage: 0,
      },
      startingBalances: {
        preTax, // small -> Traditional's own cap covers little
        taxFree: 0,
        afterTax: 3000000, // huge -> brokerage carries most of the burden
        afterTaxBasis, // large realized-gains portion by default
        hsa: 0,
      },
      startingAccountBalances: {
        "401k": { structure: "roth_traditional", traditional: preTax, roth: 0 },
        "403b": { structure: "roth_traditional", traditional: 0, roth: 0 },
        hsa: { structure: "single_bucket", balance: 0 },
        ira: { structure: "roth_traditional", traditional: 0, roth: 0 },
        brokerage: {
          structure: "basis_tracking",
          balance: 3000000,
          basis: afterTaxBasis,
        },
      },
      annualExpenses: 150000,
      decumulationAnnualExpenses: 150000,
      inflationRate: 0.03,
      returnRates: [{ label: "6%", rate: 0.06 }],
      birthYear: 1965,
      socialSecurityAnnual: 0,
      ssStartAge: 67,
      asOfDate: AS_OF,
      filingStatus: "MFJ",
    }),
  );
}

describe("end-to-end: LTCG brackets actually grow through the real engine", () => {
  it("a stale (grown) LTCG threshold shifts real dollars out of the 15% tier and into the free 0% tier, versus the ungrown baseline", () => {
    const base = calculateProjection(makeLtcgHeavyInput(undefined));
    const grown = calculateProjection(makeLtcgHeavyInput(2015)); // 10y stale

    const baseYear3 = base.projectionByYear.filter(
      (y) => y.phase === "decumulation",
    )[2]!;
    const grownYear3 = grown.projectionByYear.filter(
      (y) => y.phase === "decumulation",
    )[2]!;

    const pricedAmount = (yr: typeof baseYear3) =>
      (yr.discretionaryTierBreakdown ?? [])
        .filter((t) => t.source === "brokerage" && t.costRate > 0)
        .reduce((s, t) => s + t.amount, 0);

    // Base (ungrown, 10 years past the tax data's vintage): a real chunk
    // of the brokerage draw spills into the priced 15% tier every year.
    expect(pricedAmount(baseYear3)).toBeGreaterThan(0);
    // Grown: the same household, same need, but with a correctly-grown
    // LTCG threshold -- less (here, none) of the draw needs the priced
    // tier at all.
    expect(pricedAmount(grownYear3)).toBeLessThan(pricedAmount(baseYear3));
  });

  it("real tax cost is lower with the grown (correct) LTCG threshold than with the frozen one, for an identical household/need", () => {
    const base = calculateProjection(makeLtcgHeavyInput(undefined));
    const grown = calculateProjection(makeLtcgHeavyInput(2015));

    const baseYear3 = base.projectionByYear.filter(
      (y) => y.phase === "decumulation",
    )[2]!;
    const grownYear3 = grown.projectionByYear.filter(
      (y) => y.phase === "decumulation",
    )[2]!;

    expect(grownYear3.taxCost).toBeLessThan(baseYear3.taxCost);
  });
});

// The two tests above set enableRothConversions: false, so the entire
// rothConversionAmount > 0 branch in decumulation-year.ts's Roth-conversion
// recompute block -- 4 of the 6 splice points this phase swapped from
// taxRates.ltcgBrackets to grownLtcgBrackets (the computeLtcgTax call and
// both branches of the post-conversion getLtcgRate lookup) -- was never
// exercised growth-aware. This is exactly the "missing wiring-regression
// test" class of finding Phase 1's diff review made; this block closes it.
describe("end-to-end: LTCG brackets grow through the Roth-conversion recompute path too", () => {
  // Comparing base-vs-grown taxCost alone would be confounded: ordinary
  // bracket + standard deduction growth (Phase 1, already covered) also
  // shifts taxCost, so a naive delta could pass even if this phase's
  // grownLtcgBrackets wiring into the conversion recompute block
  // (computeLtcgTax's brokerageTaxCost call, decumulation-year.ts:862)
  // were silently reverted to the raw ungrown table. Isolate the
  // LTCG-specific contribution with a differences-in-differences design
  // instead: run the SAME conversion scenario twice, once with a large
  // embedded brokerage gain (LTCG bracket growth matters a lot) and once
  // with almost none (LTCG bracket growth is nearly irrelevant — basis is
  // almost the whole balance). Ordinary-bracket growth affects both
  // pairs equally; only the LTCG-specific growth should make the
  // large-gains pair's base-vs-grown delta meaningfully bigger than the
  // near-zero-gains pair's delta. Verified by mutation: reverting the
  // computeLtcgTax call at line 862 to the raw (ungrown) table collapses
  // this gap to ~0, while it survives untouched today.
  it("the LTCG-driven portion of the base-vs-grown tax delta is real, not just the ordinary-bracket delta leaking through", () => {
    const opts = { enableRothConversions: true, rothConversionTarget: 0.24 };
    const preTax = 100000; // sized so the conversion lands ordinary income near the LTCG bracket boundary that growth actually moves
    // Retiring next year, so the first retirement year converts a whole year.
    const run = (taxDataYear: number | undefined, basis: number) =>
      calculateProjection({
        ...makeLtcgHeavyInput(taxDataYear, opts, basis, preTax),
        retirementYear: AS_OF.getFullYear() + 1,
      });

    const largeGainsBase = run(undefined, 500000);
    const largeGainsGrown = run(2015, 500000);
    const nearZeroGainsBase = run(undefined, 2999000);
    const nearZeroGainsGrown = run(2015, 2999000);

    // The small Traditional balance in this fixture converts almost
    // entirely in the FIRST decumulation year (there's little left to
    // convert afterward), so that's the year that actually exercises the
    // recompute block -- not a later one.
    const firstDecum = (r: typeof largeGainsBase) =>
      r.projectionByYear.find((y) => y.phase === "decumulation")!;

    const lgBase = firstDecum(largeGainsBase);
    const lgGrown = firstDecum(largeGainsGrown);
    const zgBase = firstDecum(nearZeroGainsBase);
    const zgGrown = firstDecum(nearZeroGainsGrown);

    // All four scenarios must actually be exercising conversions --
    // otherwise this test would pass vacuously without ever touching the
    // recompute block it exists to cover.
    for (const y of [lgBase, lgGrown, zgBase, zgGrown]) {
      expect(y.rothConversionAmount ?? 0).toBeGreaterThan(0);
    }

    // The display-only `getLtcgRate` splice points (postConversionLtcgRate,
    // emitted as `ltcgRate`) are separate from the taxCost-affecting
    // computeLtcgTax splice checked below -- assert those directly too.
    // Verified by mutation: reverting either getLtcgRate call inside the
    // rothConversionAmount > 0 branch back to taxRates.ltcgBrackets makes
    // lgGrown.ltcgRate equal lgBase.ltcgRate (0.15) instead of dropping to 0.
    expect(lgGrown.ltcgRate).not.toBe(lgBase.ltcgRate);

    // The conversion's re-priced gains tax is in its own tax: the year's is both.
    const yearTax = (y: typeof lgBase) =>
      y.phase === "decumulation" ? y.taxCost + y.rothConversionTaxCost : NaN;
    const largeGainsDelta = yearTax(lgBase) - yearTax(lgGrown);
    const nearZeroGainsDelta = yearTax(zgBase) - yearTax(zgGrown);

    // The LTCG-specific contribution to the delta -- isolated from the
    // ordinary-bracket growth both scenarios share equally -- must clear
    // a threshold verified (by mutation) to sit between the fixed
    // (~$9,017) and mutated (~$4,670) values: handing the conversion
    // year's gains tax (`conversion-year-reprice.ts`) the raw
    // taxRates.ltcgBrackets drops this gap below the threshold below.
    expect(largeGainsDelta - nearZeroGainsDelta).toBeGreaterThan(6800);
  });
});

describe("growIrmaaBrackets", () => {
  const DB_BRACKETS = {
    MFJ: [
      { magiThreshold: 206000, annualSurcharge: 1056 },
      { magiThreshold: 750000, annualSurcharge: 2640 },
    ],
  };
  /** A grown table's thresholds by row, and which row it marks as the top tier. */
  const thresholds = (t: IrmaaBracketTable, row: string) =>
    t[row]!.map((b) => b.magiThreshold);
  const topTiers = (t: IrmaaBracketTable, row: string) =>
    t[row]!.map((b) => b.topTier);

  it("is a no-op at growthFactor 1, marking the top tier", () => {
    expect(growIrmaaBrackets(DB_BRACKETS, 1, 1)).toEqual({
      MFJ: [
        { ...DB_BRACKETS.MFJ[0], topTier: false },
        { ...DB_BRACKETS.MFJ[1], topTier: true },
      ],
    });
  });

  // Unlike growLtcgBrackets (threshold only), BOTH fields scale here --
  // annualSurcharge growth isn't optional decoration, it keeps IRMAA's
  // weight in withdrawal-bracket-optimizer.ts's lifetimeTax objective
  // consistent with the now-grown taxCost/rothConversionTaxCost terms it's
  // summed against (see growIrmaaBrackets' own docblock).
  it("scales both magiThreshold and annualSurcharge by the growth factor, the top threshold by its own", () => {
    const grown = growIrmaaBrackets(DB_BRACKETS, 1.5, 1.2);
    expect(grown.MFJ![0]!.magiThreshold).toBeCloseTo(206000 * 1.5, 5);
    expect(grown.MFJ![0]!.annualSurcharge).toBeCloseTo(1056 * 1.5, 5);
    expect(grown.MFJ![1]!.magiThreshold).toBeCloseTo(750000 * 1.2, 5);
    expect(grown.MFJ![1]!.annualSurcharge).toBeCloseTo(2640 * 1.5, 5);
  });

  it("grows the shipped table", () => {
    const grown = growIrmaaBrackets(IRMAA_BRACKETS, 1.5, 1.5);
    expect(grown.MFJ![0]!.magiThreshold).toBeCloseTo(
      IRMAA_BRACKETS.MFJ![0]!.magiThreshold * 1.5,
      5,
    );
  });

  it("maps over every filing-status key, not just one", () => {
    const grown = growIrmaaBrackets(IRMAA_BRACKETS, 1.5, 1.5);
    expect(Object.keys(grown).sort()).toEqual(["HOH", "MFJ", "Single"]);
  });

  // The statutory top tier is the last row when its threshold reaches the
  // statute's floor for its row ($500,000; $750,000 jointly), never the last
  // row by position: a table without it grows every row as an ordinary tier.
  it.each([2025, 2026] as const)(
    "holds the %i table's $500,000 / $750,000 row and grows the rest",
    (year) => {
      const shipped = shippedTaxTables(year).irmaaBrackets;
      const grown = growIrmaaBrackets(shipped, 1.03, 1);
      for (const [row, top] of [
        ["Single", 500_000],
        ["HOH", 500_000],
        ["MFJ", 750_000],
      ] as const) {
        const stored = thresholds(shipped, row);
        expect(thresholds(grown, row)).toEqual([
          ...stored.slice(0, -1).map((t) => t * 1.03),
          top,
        ]);
        expect(topTiers(grown, row)).toEqual([
          false,
          false,
          false,
          false,
          true,
        ]);
      }
    },
  );

  it("grows every row of a table without the top tier, its last row too", () => {
    // 2026 Single without the $500,000 row, to 2027 at 3%: 205,000 grows to
    // 211,150 (it was held, so MAGI 208,000 paid that tier).
    const fourTiers = {
      Single: IRMAA_BRACKETS.Single!.filter((b) => b.magiThreshold < 500_000),
    };
    const grown = growIrmaaBrackets(fourTiers, 1.03, 1);
    expect(thresholds(grown, "Single")).toEqual(
      [109_000, 137_000, 171_000, 205_000].map((t) => t * 1.03),
    );
    expect(grown.Single![3]!.magiThreshold).toBeCloseTo(211_150, 5);
    expect(topTiers(grown, "Single")).toEqual([false, false, false, false]);
  });

  it("reads a one-row table by its threshold", () => {
    const grown = growIrmaaBrackets(
      {
        Single: [{ magiThreshold: 205_000, annualSurcharge: 10 }],
        MFJ: [{ magiThreshold: 750_000, annualSurcharge: 40 }],
      },
      2,
      3,
    );
    expect(thresholds(grown, "Single")).toEqual([410_000]);
    expect(topTiers(grown, "Single")).toEqual([false]);
    expect(thresholds(grown, "MFJ")).toEqual([2_250_000]);
    expect(topTiers(grown, "MFJ")).toEqual([true]);
    expect(grown.MFJ![0]!.annualSurcharge).toBe(80);
  });

  it("grows every row of a year before the top tier existed", () => {
    // 2018's thresholds (CMS 2018 fact sheet; surcharges here are
    // placeholders): the last tier, above $160,000 / $320,000, is ordinary.
    const y2018 = {
      Single: tiers([85_000, 107_000, 133_000, 160_000], [1, 2, 3, 4]),
      MFJ: tiers([170_000, 214_000, 266_000, 320_000], [1, 2, 3, 4]),
    };
    const grown = growIrmaaBrackets(y2018, 2, 1);
    expect(thresholds(grown, "Single")).toEqual([
      170_000, 214_000, 266_000, 320_000,
    ]);
    expect(thresholds(grown, "MFJ")).toEqual([
      340_000, 428_000, 532_000, 640_000,
    ]);
    expect(topTiers(grown, "MFJ")).toEqual([false, false, false, false]);
  });

  it("takes an indexed top threshold above the floor as the top tier", () => {
    // A table from 2028 on: the top tier indexed past $500,000.
    const grown = growIrmaaBrackets(
      { HOH: tiers([112_000, 515_000], [1, 2]) },
      1.5,
      1.2,
    );
    expect(grown.HOH![0]!.magiThreshold).toBeCloseTo(168_000, 5);
    expect(grown.HOH![1]!.magiThreshold).toBeCloseTo(618_000, 5);
    expect(topTiers(grown, "HOH")).toEqual([false, true]);
  });
});

// Phase 3 end-to-end wiring guard (2026-08-31) -- IRMAA has TWO
// independent call sites that both needed the grown table threaded in,
// on TWO DIFFERENT growth vintages (see decumulation-year.ts's
// grownIrmaaBracketsForCheck/grownIrmaaBracketsForCap docblocks):
//
//  1. checkIrmaa (irmaa-check.ts) -- reports irmaaCost/
//     warnings, grown to the CURRENT year's vintage.
//  2. performRothConversion's IRMAA-aware cap -- actually LIMITS
//     rothConversionAmount (a real withdrawal number, not just display),
//     grown to year+2's vintage (IRMAA's own 2-year MAGI lookback).
//
// Both tests below are verified BY ACTUAL MUTATION, not assumed: omitting
// `irmaaBrackets: grownIrmaaBracketsForCheck` from the checkIrmaa call
// site collapses year 2028's irmaaCost from $0 back to $1,056 (the
// household's MAGI no longer clears the still-frozen cliff) while leaving
// every rothConversionAmount byte-identical to the fixed run (this
// mutation is fully isolated to the check side). Omitting
// `brackets: thisYear.tables.grownIrmaaBracketsForCap` from the cap's
// terms (`irmaaCapTerms`, performRothConversion's `irmaa.brackets`) instead leaves year 2026's rothConversionAmount at $42,821.79
// (vs. $3,367.19 fixed) -- and this one is NOT isolated: the much larger
// conversion raises MAGI, which (via the module's own documented
// Roth-conversions-affect-MAGI-affects-IRMAA feedback chain) ALSO flips
// year 2028's irmaaCost away from its correctly-grown trajectory, so a
// cap-side revert fails BOTH tests below, not just the cap one. This
// cross-contamination is verified directly here — the two paths are
// independent in wiring (neither
// call site's grown-table SOURCE depends on the other), but not in the
// values they produce, because of the feedback loop.
function makeIrmaaHouseholdInput(): ProjectionInput {
  return engineInput(
    withCapsAge<FixtureInput>({
      budgetContributionLines: 0,
      accumulationDefaults: makeAccumulationDefaults({
        contributionRate: 0.2,
        accountSplits: {
          "401k": 0.2,
          "403b": 0,
          hsa: 0.05,
          ira: 0.05,
          brokerage: 0.7,
        },
        taxSplits: { "401k": 0.9, ira: 1.0 },
      }),
      decumulationDefaults: {
        withdrawalRate: 0.04,
        withdrawalRoutingMode: "bracket_filling",
        withdrawalOrder: ["401k", "403b", "ira", "brokerage", "hsa"],
        withdrawalSplits: {
          "401k": 0.35,
          "403b": 0,
          ira: 0.25,
          brokerage: 0.3,
          hsa: 0.1,
        },
        withdrawalTaxPreference: { "401k": "traditional", ira: "traditional" },
        distributionTaxRates: {
          rothBracketOverlay: true,
          ...shippedTaxTables(),
          // A fixed table, not the shipped year's: this household's MAGI is
          // placed between its first tier and that tier grown two years, and
          // a tax-data update must not move it across.
          irmaaBrackets: IRMAA_MECHANISM_BRACKETS,
          traditionalFallbackRate: 0.15,
          roth: 0,
          hsa: 0,
          brokerage: 0.15,
          rothBracketTarget: 0.24,
          taxBrackets: MFJ_2025_SCHEDULE,
          // The shipped tables are 2026's; projection years grow from it.
          taxDataYear: DATA_YEAR,
          standardDeduction: 32200,
          enableRothConversions: true,
          rothConversionTarget: 0.32,
        },
      },
      accumulationOverrides: [],
      decumulationOverrides: [],
      currentAge: 65,
      people: onePerson(new Date("2025-03-07").getFullYear() - 65),
      retirementYear: new Date("2025-03-07").getFullYear() + 0,
      projectionEndYear: new Date("2025-03-07").getFullYear() + 30,
      currentSalary: 0,
      salaryGrowthRate: 0.03,
      salaryCap: null,
      salaryOverrides: [],
      budgetOverrides: [],
      irsLimitCaps: capsFromBaseLimits({
        baseLimits: {
          "401k": 23500,
          "403b": 23500,
          hsa: 4300,
          ira: 7000,
          brokerage: 0,
        },
        catchupLimits: {
          "401k": 7500,
          ira: 1000,
          hsa: 1000,
          "401k_super": 11250,
        },
        currentAge: 65,
      }),
      limitGrowthRate: 0.02,

      employerMatchRateByCategory: {
        "401k": 0.03,
        "403b": 0,
        hsa: 0,
        ira: 0,
        brokerage: 0,
      },
      startingBalances: {
        preTax: 1000000,
        taxFree: 0,
        afterTax: 500000,
        afterTaxBasis: 300000,
        hsa: 0,
      },
      startingAccountBalances: {
        "401k": {
          structure: "roth_traditional",
          traditional: 1000000,
          roth: 0,
        },
        "403b": { structure: "roth_traditional", traditional: 0, roth: 0 },
        hsa: { structure: "single_bucket", balance: 0 },
        ira: { structure: "roth_traditional", traditional: 0, roth: 0 },
        brokerage: {
          structure: "basis_tracking",
          balance: 500000,
          basis: 300000,
        },
      },
      annualExpenses: 180000,
      decumulationAnnualExpenses: 180000,
      inflationRate: 0.03,
      returnRates: [{ label: "6%", rate: 0.06 }],
      birthYear: 1960,
      socialSecurityAnnual: 0,
      ssStartAge: 67,
      asOfDate: new Date("2025-03-07"),
      filingStatus: "MFJ",
      enableIrmaaAwareness: true,
    }),
  );
}

describe("end-to-end: IRMAA brackets grow through both the check and Roth-conversion-cap paths", () => {
  it("checkIrmaa's irmaaCost reflects the grown (current-year) threshold, not the frozen one", () => {
    const r = calculateProjection(makeIrmaaHouseholdInput());
    const y2028 = r.projectionByYear.find(
      (y): y is EngineDecumulationYear =>
        y.phase === "decumulation" && y.year === 2028,
    )!;
    // Verified by mutation: with grownIrmaaBracketsForCheck correctly
    // wired, this household's MAGI clears the (grown) first IRMAA tier by
    // 2028 -- irmaaCost drops to 0. Omitting the wiring (falling back to
    // the frozen 2026 threshold) keeps it pinned at $1,056 indefinitely.
    expect(y2028.irmaaCost).toBe(0);
  });

  it("performRothConversion's IRMAA-aware cap uses the grown (year+2) threshold, materially changing rothConversionAmount", () => {
    const r = calculateProjection(makeIrmaaHouseholdInput());
    const y2026 = r.projectionByYear.find(
      (y): y is EngineDecumulationYear =>
        y.phase === "decumulation" && y.year === 2026,
    )!;
    // Verified by mutation: with grownIrmaaBracketsForCap correctly wired,
    // the cap allows $2,976.17 of conversion this year. Omitting the
    // wiring (capping against the ungrown, year-2026-vintage cliff instead
    // of the year-2028 one that actually governs this year's MAGI) instead
    // allows $42,430.77 -- more than 10x as much. The mechanism is a TIER
    // CHANGE, not a proportional gap: this household's pre-conversion MAGI
    // sits between the raw $206,000 first-tier threshold and its grown
    // ~$218,545 (year+2) value, so the ungrown cap sees MAGI already past
    // tier 1 (getNextIrmaaCliff returns tier 2's $258,000, leaving far more
    // room before the NEXT cliff) while the correctly-grown cap sees MAGI
    // still below tier 1 (returns $218,545, leaving much less room).
    // Growing the threshold can tighten a cap as easily as loosen one,
    // depending on which side of a tier boundary a household's MAGI lands
    // on -- not a proportional "two extra years of growth" gap.
    expect(y2026.rothConversionAmount).toBeGreaterThan(0);
    expect(y2026.rothConversionAmount).toBeLessThan(20000);
  });
});

// Phase 4 end-to-end wiring guard (2026-08-31) -- ACA subsidy cliff (400%
// FPL). Single call site (checkAca), single vintage (no 2-year lookback
// the way IRMAA has -- confirmed via concept review: ACA premium tax
// credits are computed on the coverage year's OWN income). Grown via a
// `fplGrowthFactor` multiplier at the point of use rather than a
// table-level `grow*` helper, since there's no `fpl_by_household`-style
// DB override to grow (confirmed -- no such table in schema-pg.ts).
//
// Verified BY ACTUAL MUTATION: reverting `checkAca`'s
// `getAcaSubsidyCliff(householdSize) * fplGrowthFactor` back to the raw
// `getAcaSubsidyCliff(householdSize)` flips `acaSubsidyPreserved` from
// `true` to `false` at year 2028 for this household (nominal MAGI grows
// roughly in step with the correctly-grown cliff, staying just under it,
// while the frozen cliff gets caught by 2028) -- two years earlier than
// the fixed run's own flip at 2030 (a separate, unrelated dynamic in this
// fixture's withdrawal routing, not part of what this test asserts).
function makeAcaHouseholdInput(): ProjectionInput {
  return engineInput(
    withCapsAge<FixtureInput>({
      budgetContributionLines: 0,
      accumulationDefaults: makeAccumulationDefaults({
        contributionRate: 0.2,
        accountSplits: {
          "401k": 0.2,
          "403b": 0,
          hsa: 0.05,
          ira: 0.05,
          brokerage: 0.7,
        },
        taxSplits: { "401k": 0.9, ira: 1.0 },
      }),
      decumulationDefaults: {
        withdrawalRate: 0.04,
        withdrawalRoutingMode: "bracket_filling",
        withdrawalOrder: ["401k", "403b", "ira", "brokerage", "hsa"],
        withdrawalSplits: {
          "401k": 0.35,
          "403b": 0,
          ira: 0.25,
          brokerage: 0.3,
          hsa: 0.1,
        },
        withdrawalTaxPreference: { "401k": "traditional", ira: "traditional" },
        distributionTaxRates: {
          rothBracketOverlay: true,
          ...shippedTaxTables(),
          traditionalFallbackRate: 0.15,
          roth: 0,
          hsa: 0,
          brokerage: 0.15,
          rothBracketTarget: 0.12,
          taxBrackets: MFJ_2025_SCHEDULE,
          // The shipped tables are 2026's; projection years grow from it.
          taxDataYear: DATA_YEAR,
          standardDeduction: 32200,
          enableRothConversions: false,
        },
      },
      accumulationOverrides: [],
      decumulationOverrides: [],
      currentAge: 60,
      people: onePerson(new Date("2025-03-07").getFullYear() - 60),
      retirementYear: new Date("2025-03-07").getFullYear() + 0,
      projectionEndYear: new Date("2025-03-07").getFullYear() + 30,
      currentSalary: 0,
      salaryGrowthRate: 0.03,
      salaryCap: null,
      salaryOverrides: [],
      budgetOverrides: [],
      irsLimitCaps: capsFromBaseLimits({
        baseLimits: {
          "401k": 23500,
          "403b": 23500,
          hsa: 4300,
          ira: 7000,
          brokerage: 0,
        },
        catchupLimits: {
          "401k": 7500,
          ira: 1000,
          hsa: 1000,
          "401k_super": 11250,
        },
        currentAge: 60,
      }),
      limitGrowthRate: 0.02,

      employerMatchRateByCategory: {
        "401k": 0.03,
        "403b": 0,
        hsa: 0,
        ira: 0,
        brokerage: 0,
      },
      startingBalances: {
        preTax: 900000,
        taxFree: 0,
        afterTax: 100000,
        afterTaxBasis: 80000,
        hsa: 0,
      },
      startingAccountBalances: {
        "401k": { structure: "roth_traditional", traditional: 900000, roth: 0 },
        "403b": { structure: "roth_traditional", traditional: 0, roth: 0 },
        hsa: { structure: "single_bucket", balance: 0 },
        ira: { structure: "roth_traditional", traditional: 0, roth: 0 },
        brokerage: {
          structure: "basis_tracking",
          balance: 100000,
          basis: 80000,
        },
      },
      annualExpenses: 74000,
      decumulationAnnualExpenses: 74000,
      inflationRate: 0.03,
      returnRates: [{ label: "6%", rate: 0.06 }],
      birthYear: 1965,
      socialSecurityAnnual: 0,
      ssStartAge: 67,
      asOfDate: new Date("2025-03-07"),
      filingStatus: "MFJ",
      enableAcaAwareness: true,
      householdSize: 2,
    }),
  );
}

describe("end-to-end: ACA subsidy cliff grows through checkAca", () => {
  it("acaSubsidyPreserved reflects the grown (current-year) cliff, staying true through 2029 instead of flipping false by 2028", () => {
    const r = calculateProjection(makeAcaHouseholdInput());
    const y2028 = r.projectionByYear.find(
      (y): y is EngineDecumulationYear =>
        y.phase === "decumulation" && y.year === 2028,
    )!;
    const y2029 = r.projectionByYear.find(
      (y): y is EngineDecumulationYear =>
        y.phase === "decumulation" && y.year === 2029,
    )!;
    expect(y2028.acaSubsidyPreserved).toBe(true);
    expect(y2029.acaSubsidyPreserved).toBe(true);
    expect(y2028.acaStatus).toBe("kept");
    expect(y2028.acaMagiHeadroom).toBeGreaterThan(0);
  });

  it("with awareness off every year is not checked, not lost (verdict N8)", () => {
    const r = calculateProjection({
      ...makeAcaHouseholdInput(),
      enableAcaAwareness: false,
    });
    const rows = r.projectionByYear.filter(
      (y): y is EngineDecumulationYear => y.phase === "decumulation",
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const y of rows) {
      expect(y.acaStatus).toBe("not_checked");
      expect(y.acaSubsidyPreserved).toBe(false);
      expect(y.acaMagiHeadroom).toBe(0);
    }
  });
});

describe("taxTableYears — each table grows from its own year", () => {
  it("each table uses its own year", () => {
    expect(
      taxTableYears({
        taxDataYear: 2027,
        taxBracketsYear: 2026,
        ltcgBracketsYear: 2026,
        irmaaBracketsYear: 2025,
        fplYear: 2027,
      }),
    ).toEqual({
      standardDeduction: 2027,
      brackets: 2026,
      ltcg: 2026,
      irmaa: 2025,
      fpl: 2027,
    });
  });

  it("a table without its own year grows from the limits year", () => {
    expect(taxTableYears({ taxDataYear: 2027 })).toEqual({
      standardDeduction: 2027,
      brackets: 2027,
      ltcg: 2027,
      irmaa: 2027,
      fpl: 2027,
    });
  });

  it("no years at all means no growth, for every table alike", () => {
    expect(taxTableYears({ irmaaBracketsYear: 2025, fplYear: 2025 })).toEqual({
      standardDeduction: undefined,
      brackets: undefined,
      ltcg: undefined,
      irmaa: undefined,
      fpl: undefined,
    });
  });
});

describe("yearTaxRates — a year reads its own stored tax year", () => {
  const year = (taxDataYear: number, standardDeduction: number) => ({
    taxDataYear,
    taxBracketsYear: taxDataYear,
    standardDeduction,
    ltcgBrackets: LTCG_BRACKETS,
    irmaaBrackets: IRMAA_BRACKETS,
    fplByHousehold: { 1: 15_000 + taxDataYear },
    qcdAnnualLimit: 100_000,
  });
  const rates = {
    traditionalFallbackRate: 0.1,
    roth: 0,
    hsa: 0,
    brokerage: 0.15,
    rothBracketOverlay: false,
    taxMultiplier: 1,
    ...year(2027, 16_600),
    earlierTaxYears: [year(2025, 15_750), year(2026, 16_100)],
  };

  it("a year before the newest reads the newest stored year at or before it", () => {
    expect(yearTaxRates(rates, 2026).standardDeduction).toBe(16_100);
    expect(yearTaxRates(rates, 2026).taxDataYear).toBe(2026);
    expect(yearTaxRates(rates, 2025).fplByHousehold).toEqual({ 1: 17_025 });
  });

  it("the newest year and every later one read the newest", () => {
    expect(yearTaxRates(rates, 2027)).toBe(rates);
    expect(yearTaxRates(rates, 2040)).toBe(rates);
  });

  it("a year before every stored one reads the oldest, never grown back", () => {
    const r = yearTaxRates(rates, 2024);
    expect(r.taxDataYear).toBe(2025);
    expect(taxGrowthYears(2024, r.taxDataYear)).toBe(0);
  });

  it("settings that aren't tables stay the plan's", () => {
    const r = yearTaxRates(rates, 2026);
    expect(r.brokerage).toBe(0.15);
    expect(r.traditionalFallbackRate).toBe(0.1);
    expect(r.earlierTaxYears).toBe(rates.earlierTaxYears);
  });

  it("no earlier years: every year reads the one set", () => {
    const one = { ...rates, earlierTaxYears: undefined };
    expect(yearTaxRates(one, 2025)).toBe(one);
  });
});

describe("end-to-end: withholding brackets grow from their own year", () => {
  it("older brackets than the limits year grow one more year (and the cap moves)", () => {
    const year = AS_OF.getFullYear();
    const sameYear = calculateProjection(makeInput({ taxDataYear: year }));
    const olderBrackets = calculateProjection(
      makeInput({ taxDataYear: year, taxBracketsYear: year - 1 }),
    );
    const cap = (r: typeof sameYear) =>
      r.projectionByYear.find((y) => y.phase === "decumulation")!.bracketRoom!
        .traditionalCap;
    expect(cap(olderBrackets)).toBeGreaterThan(cap(sameYear));
  });
});
