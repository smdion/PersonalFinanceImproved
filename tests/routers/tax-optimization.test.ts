/**
 * Tax Optimization surface — `projection.computeTaxProjection` /
 * `computeWithdrawalStrategyComparison` / `computeRothConversionWhatIf`.
 *
 * Mirrors `withdrawal-bracket-optimizer.test.ts`: null/empty result when
 * unseeded, a real shape with a fixed seeded household, auth gating, and
 * a golden-file snapshot of the derived `TaxYearRow[]` (NOT raw engine
 * output — the snapshot is over the router's own contract so an unrelated
 * engine tweak that leaves the contract intact doesn't churn it). The
 * targeted assertions alongside it (row count, monotonic cumulative tax,
 * non-negative federal tax) are what actually guard behaviour; the
 * snapshot just catches an unintended shape change.
 *
 * The engine call here is the DETERMINISTIC projection (no RNG), so the
 * snapshot is stable run-to-run.
 */
import "./setup-mocks";
import { describe, it, expect, assert } from "vitest";
import {
  createTestCallerFor,
  adminSession,
  seedFirstProfileWithRaise,
  seedStandardDataset,
} from "./setup";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type * as sqliteSchema from "@/lib/db/schema-sqlite";
import * as schema from "@/lib/db/schema-sqlite";
import { projectionRouter } from "@/server/routers/projection";

const createTestCaller = createTestCallerFor({
  projection: projectionRouter,
});

const RETIREMENT_AGE = 65;
const END_AGE = 90;

/** Same fixture shape as withdrawal-bracket-optimizer.test.ts —
 *  duplicated locally (the helper there isn't exported) to keep this file
 *  self-contained, per the convention of the single-endpoint router test
 *  files in this directory. Roth conversions ON so the Roth-related
 *  columns and the what-if procedure have something to chew on. */
function seedTaxOptHousehold(db: BetterSQLite3Database<typeof sqliteSchema>) {
  const { personId, perfAcctId } = seedStandardDataset(db);

  db.insert(schema.retirementSettings)
    .values({
      personId,
      retirementAge: RETIREMENT_AGE,
      endAge: END_AGE,
      returnAfterRetirement: "0.05",
      annualInflation: "0.03",
      postRetirementInflation: "0.025",
      withdrawalRate: "0.04",
      taxMultiplier: "1.0",
      grossUpForTaxes: true,
      withdrawalStrategy: "fixed",
      gkSkipInflationAfterLoss: true,
      socialSecurityMonthly: "2500",
      ssStartAge: 67,
      enableRothConversions: true,
      enableIrmaaAwareness: true,
      enableAcaAwareness: false,
      householdSize: 2,
      filingStatus: "MFJ",
    })
    .run();
  seedFirstProfileWithRaise(db, "0.02");

  db.insert(schema.returnRateTable)
    .values({ age: 35, rateOfReturn: "0.07" })
    .run();
  db.insert(schema.returnRateTable)
    .values({ age: 65, rateOfReturn: "0.05" })
    .run();

  db.insert(schema.contributionAccounts)
    .values({
      accountType: "401k",
      taxTreatment: "pre_tax",
      employerMatchType: "none",
      isActive: true,
      personId,
      performanceAccountId: perfAcctId,
      parentCategory: "Retirement",
    })
    .run();
}

describe("projection router — computeTaxProjection", () => {
  it("no return rate: each tool says to set one, instead of the engine throwing", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedTaxOptHousehold(db);
      db.delete(schema.returnRateTable).run();
      expect(await caller.projection.computeTaxProjection({})).toMatchObject({
        rows: [],
        notConfigured: "no_return_rate",
      });
      expect(
        await caller.projection.computeWithdrawalStrategyComparison({
          strategies: [
            { label: "A", mode: "waterfall" },
            { label: "B", mode: "bracket_filling" },
          ],
        }),
      ).toMatchObject({ strategies: [], notConfigured: "no_return_rate" });
      expect(
        await caller.projection.computeRothConversionWhatIf({
          mode: "optimize",
        }),
      ).toMatchObject({ result: null, notConfigured: "no_return_rate" });
    } finally {
      cleanup();
    }
  });

  it("returns an empty result when no retirement data is seeded", async () => {
    const { caller, cleanup } = await createTestCaller(adminSession);
    try {
      const res = await caller.projection.computeTaxProjection({});
      expect(res).toEqual({ rows: [], meta: null });
    } finally {
      cleanup();
    }
  });

  it("rejects unauthenticated access", async () => {
    const { caller, cleanup } = await createTestCaller({
      user: null as never,
      expires: "",
    } as never);
    try {
      await expect(
        caller.projection.computeTaxProjection({}),
      ).rejects.toThrow();
    } finally {
      cleanup();
    }
  });

  it("returns one row per decumulation year with a monotonic cumulative tax", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedTaxOptHousehold(db);

      const res = await caller.projection.computeTaxProjection({});
      // The engine's decumulation phase spans retirementAge through
      // endAge — 26 years for 65->90.
      expect(res.rows.length).toBe(END_AGE - RETIREMENT_AGE + 1);
      expect(res.meta?.bracketsThroughYear).toBeGreaterThan(2020);

      let prevCumulative = -1;
      let prevYear = 0;
      for (const row of res.rows) {
        expect(row.federalTax).toBeGreaterThanOrEqual(0);
        expect(row.cumulativeTax).toBeGreaterThanOrEqual(prevCumulative);
        expect(row.year).toBeGreaterThan(prevYear);
        prevCumulative = row.cumulativeTax;
        prevYear = row.year;
      }
    } finally {
      cleanup();
    }
  });

  // The figures the old 22 KB golden file held that move, by name, and
  // the ones that don't, once. This household has ACA awareness off, so
  // every row is "not checked" with no "ACA lost" flag (verdict N8;
  // answer-key ret/A31, `tests/pure/advice/report/aca-irmaa-narrative.test.ts`).
  it("every TaxYearRow's figures, by name", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedTaxOptHousehold(db);
      const res = await caller.projection.computeTaxProjection({});
      // Headline figures first.
      expect(res.rows).toHaveLength(26);
      expect(res.rows[0]!.federalTax).toBe(189.71);
      expect(res.rows[0]!.income.rothConversion).toBe(236161.82);
      // Each conversion's tax includes the tax on its own brokerage sale's gain.
      expect(res.rows.at(-1)!.cumulativeTax).toBe(74141.86);
      // That gain is investment income: 2055's NIIT is in its conversion's tax.
      expect(res.rows[0]!.niit).toBe(779.57);
      // It holds 2079-2080's Social Security past the budget (511.26 and
      // 1,264.16), reinvested and grown at 5% to the end.
      expect(res.rows.at(-1)!.retirementBalance).toBe(13943582.95);
      // What holds on every row.
      for (const r of res.rows) {
        expect(r).toMatchObject({
          acaMagiHeadroom: 0,
          acaSubsidyPreserved: false,
          acaStatus: "not_checked",
          irmaaSurcharge: 0,
          qcdAmount: 0,
          rmdExcess: 0,
          rmdShortfall: 0,
          unmetNeed: 0,
          income: { requiredMinimumDistribution: 0 },
          balanceByTaxType: { hsa: 0 },
        });
        expect(r.flags).not.toContain("ACA lost");
      }
      // 2057 is the claim year: Social Security from the June birth month,
      // 77,252.48 × 7/12 = 45,063.95, so that year draws and converts more.
      // Each year: year, age, federal tax, cumulative tax, Traditional
      // withdrawal, Roth conversion and its tax, other withdrawal, Social
      // Security and its taxable part, LTCG rate, Roth balance, retirement
      // balance, flags.
      expect(
        res.rows.map((r) => [
          r.year,
          r.age,
          r.federalTax,
          r.cumulativeTax,
          r.income.traditionalWithdrawal,
          r.income.rothConversion,
          r.rothConversionTax,
          r.income.otherWithdrawal,
          r.income.socialSecurity,
          r.taxableSocialSecurity,
          r.ltcgRate,
          r.balanceByTaxType.taxFree,
          r.retirementBalance,
          r.flags,
        ]),
      ).toEqual(
        // prettier-ignore
        [
        [2055, 65, 189.71, 31252.469999999998, 81745.73, 236161.82, 31062.76, 0, 0, 0, 0.15, 247969.91, 4351433.93, ["Roth conversion"]],
        [2056, 66, 150.09, 63560.56, 83745.01, 243699.77, 32158, 0, 0, 0, 0.15, 516253.16, 4447307.46, ["Roth conversion"]],
        [2057, 67, 0, 74141.86, 40620.84, 104320.08, 10581.3, 0, 45063.95, 38304.36, 0, 651601.9, 4615910.58, ["Roth conversion"]],
        [2058, 68, 0, 74141.86, 0, 0, 0, 0, 79570.06, 3892.51, 0, 675512.3, 4838036.41, []],
        [2059, 69, 0, 74141.86, 0, 0, 0, 0, 81957.16, 4489.29, 0, 700819.21, 5071469.53, []],
        [2060, 70, 0, 74141.86, 0, 0, 0, 0, 84415.87, 5103.97, 0, 727610.03, 5316792.87, []],
        [2061, 71, 0, 74141.86, 0, 0, 0, 0, 86948.35, 5737.09, 0, 755977.32, 5574619.3, []],
        [2062, 72, 0, 74141.86, 0, 0, 0, 0, 89556.8, 6661.64, 0, 786019.12, 5845593.2, []],
        [2063, 73, 0, 74141.86, 0, 0, 0, 0, 92243.5, 7803.49, 0, 817839.26, 6130392.04, []],
        [2064, 74, 0, 74141.86, 0, 0, 0, 0, 95010.81, 8979.59, 0, 851547.67, 6429728.09, []],
        [2065, 75, 0, 74141.86, 0, 0, 0, 0, 97861.13, 10190.98, 0, 887260.71, 6744350.15, []],
        [2066, 76, 0, 74141.86, 0, 0, 0, 0, 100796.97, 11438.71, 0, 925101.58, 7075045.49, []],
        [2067, 77, 0, 74141.86, 0, 0, 0, 0, 103820.88, 12723.87, 0, 965200.61, 7422641.72, []],
        [2068, 78, 0, 74141.86, 0, 0, 0, 0, 106935.5, 14047.59, 0, 1007695.75, 7788008.92, []],
        [2069, 79, 0, 74141.86, 0, 0, 0, 0, 110143.57, 15411.02, 0, 1052732.94, 8172061.77, []],
        [2070, 80, 0, 74141.86, 0, 0, 0, 0, 113447.88, 16815.35, 0, 1100466.56, 8575761.83, []],
        [2071, 81, 0, 74141.86, 0, 0, 0, 0, 116851.31, 18261.81, 0, 1151059.88, 9000119.91, []],
        [2072, 82, 0, 74141.86, 0, 0, 0, 0, 120356.85, 19751.66, 0, 1204685.58, 9446198.61, []],
        [2073, 83, 0, 74141.86, 0, 0, 0, 0, 123967.56, 21286.21, 0, 1261526.26, 9915114.94, []],
        [2074, 84, 0, 74141.86, 0, 0, 0, 0, 127686.58, 22866.8, 0, 1321774.97, 10408043.08, []],
        [2075, 85, 0, 74141.86, 0, 0, 0, 0, 131517.18, 24494.8, 0, 1385635.78, 10926217.3, []],
        [2076, 86, 0, 74141.86, 0, 0, 0, 0, 135462.7, 26171.65, 0, 1453324.39, 11470934.99, []],
        [2077, 87, 0, 74141.86, 0, 0, 0, 0, 139526.58, 27898.8, 0, 1525068.78, 12043559.91, []],
        [2078, 88, 0, 74141.86, 0, 0, 0, 0, 143712.37, 29677.76, 0, 1601109.86, 12645525.55, []],
        [2079, 89, 0, 74141.86, 0, 0, 0, 0, 148023.75, 31510.09, 0, 1681165.35, 13278338.65, []],
        [2080, 90, 0, 74141.86, 0, 0, 0, 0, 152464.46, 33397.4, 0, 1765223.62, 13943582.95, []],
        ],
      );
    } finally {
      cleanup();
    }
  });
});

describe("projection router — withdrawal routing DB fallback", () => {
  it("'Your current settings' resolves the household's persisted withdrawal_routing_mode, not a hardcoded default", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedTaxOptHousehold(db);
      // No client override is ever sent here (computeWithdrawalStrategyComparison's
      // input carries no decumulationDefaults) — this only proves the DB
      // value if the household's own persisted setting differs from
      // "bracket_filling" and the resolved mode reflects THAT, not the
      // schema's request-level fallback.
      db.update(schema.retirementSettings)
        .set({ withdrawalRoutingMode: "waterfall" })
        .run();

      const res = await caller.projection.computeWithdrawalStrategyComparison({
        strategies: [
          { label: "A", mode: "waterfall" },
          { label: "B", mode: "bracket_filling" },
        ],
      });
      assert(!("notConfigured" in res));
      const currentPlan = res.strategies.find(
        (s) => s.label === "Your current settings",
      );
      expect(currentPlan?.mode).toBe("waterfall");
      // The resolved order, not just the mode — the client needs this to
      // tell whether a waterfall household matches one of the named
      // presets (withdrawal-comparison.tsx's "same as your current settings"
      // annotation) rather than just sharing a routing mode.
      assert(currentPlan && "withdrawalOrder" in currentPlan);
      expect(Array.isArray(currentPlan.withdrawalOrder)).toBe(true);
      expect(currentPlan.withdrawalOrder.length).toBeGreaterThan(0);
    } finally {
      cleanup();
    }
  });
});

describe("projection router — computeWithdrawalStrategyComparison", () => {
  it("scores each strategy and names the cheapest as baselineLabel", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedTaxOptHousehold(db);
      const res = await caller.projection.computeWithdrawalStrategyComparison({
        strategies: [
          {
            label: "Traditional first",
            mode: "waterfall",
            order: ["401k", "403b", "ira", "brokerage", "hsa"],
          },
          { label: "Tax-optimized", mode: "bracket_filling" },
        ],
      });
      // 2 named strategies + the server's own "Your current settings" baseline
      // row (the household's real resolved defaults, scored the same way —
      // see computeWithdrawalStrategyComparison's docblock).
      expect(res.strategies).toHaveLength(3);
      expect(
        res.strategies.some((s) => s.label === "Your current settings"),
      ).toBe(true);
      for (const s of res.strategies) {
        expect(s.lifetimeTax).toBeGreaterThanOrEqual(0);
        expect(s).toHaveProperty("terminalByTaxType");
        expect(s).toHaveProperty("failureYear");
      }
      const cheapest = res.strategies
        .slice()
        .sort((a, b) => a.lifetimeTax - b.lifetimeTax)[0];
      // baselineLabel is only forced to the overall-cheapest when at least
      // one strategy doesn't deplete; this fixture doesn't deplete.
      expect(res.baselineLabel).toBe(cheapest!.label);
    } finally {
      cleanup();
    }
  });

  it("bracket_filling never costs more lifetime tax than naive traditional-first", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedTaxOptHousehold(db);
      const res = await caller.projection.computeWithdrawalStrategyComparison({
        strategies: [
          {
            label: "trad-first",
            mode: "waterfall",
            order: ["401k", "403b", "ira", "brokerage", "hsa"],
          },
          { label: "optimized", mode: "bracket_filling" },
        ],
      });
      const tradFirst = res.strategies.find((s) => s.label === "trad-first")!;
      const optimized = res.strategies.find((s) => s.label === "optimized")!;
      // Tax-optimized routing never loses to naive on LIFETIME tax.
      // `<=` with tolerance, not `<` — some balance mixes legitimately tie.
      expect(optimized.lifetimeTax).toBeLessThanOrEqual(
        tradFirst.lifetimeTax + 1e-6,
      );
    } finally {
      cleanup();
    }
  });
});

describe("projection router — computeRothConversionWhatIf", () => {
  it("optimize mode delegates to optimizeRothBracketTarget (candidates sorted by netCost)", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedTaxOptHousehold(db);
      const res = await caller.projection.computeRothConversionWhatIf({
        mode: "optimize",
      });
      expect(res.mode).toBe("optimize");
      expect(res.result).not.toBeNull();
      const r = res.result as {
        recommendedTarget: number | null;
        currentTarget: number | null;
        candidates: { target: number; netCost: number }[];
      };
      expect(r.candidates.length).toBeGreaterThan(0);
      for (let i = 1; i < r.candidates.length; i++) {
        expect(r.candidates[i]!.netCost).toBeGreaterThanOrEqual(
          r.candidates[i - 1]!.netCost,
        );
      }
    } finally {
      cleanup();
    }
  });

  it("explicit mode returns a before/after with a sane break-even and bounded conversions", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedTaxOptHousehold(db);

      // Baseline projection to learn the horizon + starting Traditional balance.
      const base = await caller.projection.computeTaxProjection({});
      const firstYear = base.rows[0]!.year;
      const lastYear = base.rows[base.rows.length - 1]!.year;
      const startingTraditional = base.rows[0]!.balanceByTaxType.preTax;

      const res = await caller.projection.computeRothConversionWhatIf({
        mode: "explicit",
        conversionTargets: [{ year: firstYear, targetRate: 0.24 }],
      });
      expect(res.mode).toBe("explicit");
      const r = res.result as {
        perYear: { year: number; conversionAmount: number }[];
        breakEvenYear: number | null;
        lifetimeTaxWith: number;
        lifetimeTaxWithout: number;
      };
      expect(r.perYear.length).toBeGreaterThan(0);

      if (r.breakEvenYear !== null) {
        expect(r.breakEvenYear).toBeGreaterThanOrEqual(firstYear);
        expect(r.breakEvenYear).toBeLessThanOrEqual(lastYear);
      }

      const totalConverted = r.perYear.reduce(
        (s, y) => s + y.conversionAmount,
        0,
      );
      // Can't convert more Traditional than existed at the start (+ growth
      // that lands in Traditional along the way — generous 3x headroom).
      expect(totalConverted).toBeLessThanOrEqual(startingTraditional * 3);
      expect(r.lifetimeTaxWith).toBeGreaterThanOrEqual(0);
      expect(r.lifetimeTaxWithout).toBeGreaterThanOrEqual(0);
    } finally {
      cleanup();
    }
  });
});
