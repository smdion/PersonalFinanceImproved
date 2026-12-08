/**
 * Distribution tax rates and deductions for the engine. The first block
 * uses invented figures; the answer-key block (tax/DTR-*) runs the shipped
 * 2026 limits for each filing status, so a status reading another's keys
 * fails (survivors m32, m36, m45 in the November tax verdicts).
 */
import { describe, it, expect } from "vitest";
import { buildDistributionTaxRates } from "@/lib/pure/tax/distribution-tax-rates";
import { readTaxMultiplier } from "@/lib/pure/tax/tax-multiplier";
import { MAX_TAX_MULTIPLIER } from "@/lib/constants";
import {
  shippedTaxTables,
  taxDataLimitMap,
  taxDataWithholding,
} from "../../helpers/tax-data";
import type { ReturnFilingStatus } from "@/lib/config/filing-status";

const settings = {
  rothBracketOverlay: true,
  distributionTaxRateTraditional: "0.2",
  distributionTaxRateBrokerage: "0.15",
  distributionTaxRateRoth: "0",
  distributionTaxRateHsa: null,
  taxMultiplier: "1",
  grossUpForTaxes: true,
  rothBracketTarget: "0.12",
  enableRothConversions: false,
  rothConversionTarget: null,
};
const limitsMap = {
  standard_deduction_mfj: 30000,
  additional_std_deduction_65_married: 1500,
  additional_std_deduction_65_unmarried: 2000,
  qcd_annual_limit: 100000,
};
const base = {
  settings,
  filingStatus: "MFJ" as const,
  limitsMap,
  bracketData: [],
  ltcgBracketData: {
    MFJ: [
      { threshold: 90000, rate: 0 },
      { threshold: 600000, rate: 0.15 },
      { threshold: null, rate: 0.2 },
    ],
  },
  irmaaBracketData: { MFJ: [{ magiThreshold: 200000, annualSurcharge: 1000 }] },
  fplByHousehold: { 1: 15000, 2: 20000 },
  latestTaxYear: 2026,
  sectionYears: { withholding: 2026, ltcg: 2026, irmaa: 2026, fpl: 2026 },
  taxParamsVersion: 1,
  accumulationExpenses: 80000,
  decumulationExpenses: 80000,
  annualExpensesVal: 80000,
};

describe("buildDistributionTaxRates", () => {
  it("uses the household's flat rates when no brackets are seeded", () => {
    const r = buildDistributionTaxRates(base);
    expect(r.traditionalFallbackRate).toBe(0.2);
    expect(r.brokerage).toBe(0.15);
    expect(r.hsa).toBe(0);
    expect(r.taxBrackets).toBeUndefined();
    expect(r.standardDeduction).toBe(30000);
    expect(r.additionalStdDeduction65PerSenior).toBe(1500);
    expect(r.taxDataYear).toBe(2026);
  });

  it("estimates the fallback rate from the year's brackets when seeded", () => {
    const r = buildDistributionTaxRates({
      ...base,
      bracketData: [
        { threshold: 20000, baseWithholding: 0, rate: 0.1 },
        { threshold: 90000, baseWithholding: 2000, rate: 0.12 },
        { threshold: Infinity, baseWithholding: 10400, rate: 0.22 },
      ],
    });
    expect(r.traditionalFallbackRate).toBeGreaterThan(0);
    expect(r.traditionalFallbackRate).toBeLessThan(0.12);
    expect(r.taxBrackets).toHaveLength(3);
  });

  describe("the brokerage rate goal draws price their gains at, under the tax multiplier", () => {
    const brackets = [
      { threshold: 20000, baseWithholding: 0, rate: 0.1 },
      { threshold: 90000, baseWithholding: 2000, rate: 0.12 },
      { threshold: Infinity, baseWithholding: 10400, rate: 0.22 },
    ];
    const rates = (taxMultiplier: string, bracketData = brackets) =>
      buildDistributionTaxRates({
        ...base,
        settings: { ...settings, taxMultiplier },
        bracketData,
        decumulationExpenses: 130000,
      });

    it("scales the estimated gains rate as it scales the ordinary one: 15% × 1.5 = 22.5%", () => {
      // 130,000 of spending less the 30,000 deduction is past the 90,000
      // 0% top: 15%. A goal draw's 10,000 of gains is then charged 2,250,
      // not 1,500.
      expect(rates("1").brokerage).toBe(0.15);
      expect(rates("1.5").brokerage).toBeCloseTo(0.225, 12);
    });

    it("reads a stored multiplier past the bound at the bound: 15% × 3 = 45%, not × 4", () => {
      expect(rates("4").brokerage).toBeCloseTo(0.45, 12);
    });

    it("caps it as the ordinary estimate is capped: 20% × 3 is 50%", () => {
      // 700,000 of spending less 30,000 is past the 600,000 15% top: 20%.
      const r = buildDistributionTaxRates({
        ...base,
        settings: { ...settings, taxMultiplier: "3" },
        bracketData: brackets,
        decumulationExpenses: 700000,
      });
      expect(r.brokerage).toBe(0.5);
    });

    it("leaves the household's typed rate as typed when no brackets are seeded", () => {
      expect(rates("1.5", []).brokerage).toBe(0.15);
    });
  });

  describe("the stored tax multiplier, held to 0 through MAX_TAX_MULTIPLIER", () => {
    it("reads one inside the bound as stored, with no note", () => {
      expect(readTaxMultiplier("1.5")).toEqual({
        multiplier: 1.5,
        value: 1.5,
        notes: [],
      });
      expect(readTaxMultiplier(String(MAX_TAX_MULTIPLIER))).toEqual({
        multiplier: MAX_TAX_MULTIPLIER,
        value: MAX_TAX_MULTIPLIER,
        notes: [],
      });
    });

    it.each([
      ["99.999999", MAX_TAX_MULTIPLIER],
      ["-1", 0],
    ])(
      "reads %s as %s, with a note naming the stored value",
      (stored, read) => {
        const { multiplier, notes } = readTaxMultiplier(stored);
        expect(multiplier).toBe(read);
        expect(notes).toHaveLength(1);
        expect(notes[0]).toContain(`${Number(stored)}×`);
      },
    );

    it("reads stored text that isn't a number as missing (1×), with a note", () => {
      const { multiplier, value, notes } = readTaxMultiplier("abc");
      expect(multiplier).toBe(1);
      expect(value).toBeNull();
      expect(notes).toHaveLength(1);
      expect(notes[0]).toContain("isn't a number");
      expect(notes[0]).not.toContain("NaN");
      const r = buildDistributionTaxRates({
        ...base,
        settings: { ...settings, taxMultiplier: "abc" },
      });
      expect(r.taxMultiplier).toBe(1);
    });

    it("prices the engine's taxes at the bound, not the stored value", () => {
      const r = buildDistributionTaxRates({
        ...base,
        settings: { ...settings, taxMultiplier: "99.999999" },
      });
      expect(r.taxMultiplier).toBe(MAX_TAX_MULTIPLIER);
    });
  });

  it("builds each earlier stored year's tables as the newest's, and only its tables", () => {
    const r = buildDistributionTaxRates({
      ...base,
      earlierTaxYears: [
        {
          ...base,
          limitsMap: { ...limitsMap, standard_deduction_mfj: 29000 },
          latestTaxYear: 2025,
          sectionYears: {
            withholding: 2025,
            ltcg: 2025,
            irmaa: 2025,
            fpl: 2025,
          },
        },
      ],
    });
    expect(r.standardDeduction).toBe(30000);
    expect(r.earlierTaxYears).toHaveLength(1);
    const earlier = r.earlierTaxYears![0]!;
    expect(earlier.standardDeduction).toBe(29000);
    expect(earlier.taxDataYear).toBe(2025);
    expect(earlier.taxBracketsYear).toBe(2025);
    expect(earlier).not.toHaveProperty("brokerage");
  });

  it("no earlier years: no list at all", () => {
    expect(buildDistributionTaxRates(base)).not.toHaveProperty(
      "earlierTaxYears",
    );
  });

  it("an expired senior deduction degrades to none; a missing standard deduction fails loudly", () => {
    expect(
      buildDistributionTaxRates(base).obbbaSeniorDeductionPerPerson,
    ).toBeUndefined();
    expect(() => buildDistributionTaxRates({ ...base, limitsMap: {} })).toThrow(
      /standard_deduction_mfj/,
    );
  });
});

describe("answer key: buildDistributionTaxRates per status, shipped 2026 limits", () => {
  // Every 2026 limit as shipped (`tax-data/us-federal/2026.json`), keyed
  // as the payload builder's `limitsMap`.
  const limits2026 = Object.fromEntries(
    [...taxDataLimitMap()]
      .filter(([k]) => k.startsWith("2026:"))
      .map(([k, v]) => [k.slice("2026:".length), v]),
  );
  const tables = shippedTaxTables(2026);
  const run = (filingStatus: ReturnFilingStatus, spending = 80_000) =>
    buildDistributionTaxRates({
      ...base,
      accumulationExpenses: spending,
      decumulationExpenses: spending,
      annualExpensesVal: spending,
      filingStatus,
      limitsMap: limits2026,
      bracketData: taxDataWithholding().find(
        (t) =>
          t.taxYear === 2026 &&
          t.filingStatus === filingStatus &&
          !t.w4Checkbox,
      )!.brackets,
      ltcgBracketData: tables.ltcgBrackets,
      irmaaBracketData: tables.irmaaBrackets,
      fplByHousehold: tables.fplByHousehold,
    });

  // Standard deduction: RP25 § 4.14(1) (16,100 / 32,200 / 24,150). Age
  // add-on per person 65+: RP25 § 4.14(3), 2,050 unmarried (Single, HOH),
  // 1,650 married (IRC 63(f)). Senior-deduction phase-out start: IRC
  // 151(d)(5)(C)(iii)(I), 150,000 on a joint return, 75,000 otherwise
  // (spec § 4.2, § 4.4).
  it("tax/DTR-S [TAX-25] Single: std 16,100, add-on 2,050, senior start 75,000", () => {
    const r = run("Single");
    expect(r.standardDeduction).toBe(16_100);
    expect(r.additionalStdDeduction65PerSenior).toBe(2_050);
    expect(r.obbbaSeniorPhaseoutStart).toBe(75_000);
  });

  it("tax/DTR-MFJ [TAX-25] MFJ: std 32,200, add-on 1,650, senior start 150,000", () => {
    const r = run("MFJ");
    expect(r.standardDeduction).toBe(32_200);
    expect(r.additionalStdDeduction65PerSenior).toBe(1_650);
    expect(r.obbbaSeniorPhaseoutStart).toBe(150_000);
  });

  it("tax/DTR-HOH [TAX-25] HOH: std 24,150, add-on 2,050, senior start 75,000", () => {
    const r = run("HOH");
    expect(r.standardDeduction).toBe(24_150);
    expect(r.additionalStdDeduction65PerSenior).toBe(2_050);
    expect(r.obbbaSeniorPhaseoutStart).toBe(75_000);
  });

  // The gains rate goal draws are priced at: the LTCG bracket of the
  // retirement spending as taxable income, after the return's standard
  // deduction (IRC 1(h), 63(c)). 2026 0% tops (Rev. Proc. 2025-32, as
  // shipped): 98,900 MFJ, 49,450 Single.
  it("tax/DTR-GAINS-MFJ [TAX-25] MFJ spending 120,000: 120,000 − 32,200 = 87,800 ≤ 98,900, 0%", () => {
    expect(run("MFJ", 120_000).brokerage).toBe(0);
  });

  it("tax/DTR-GAINS-S [TAX-25] Single spending 60,000: 60,000 − 16,100 = 43,900 ≤ 49,450, 0%", () => {
    expect(run("Single", 60_000).brokerage).toBe(0);
  });

  it("tax/DTR-GAINS-MFJ15 [TAX-25] MFJ spending 140,000: 140,000 − 32,200 = 107,800 > 98,900, 15%", () => {
    expect(run("MFJ", 140_000).brokerage).toBe(0.15);
  });
});
