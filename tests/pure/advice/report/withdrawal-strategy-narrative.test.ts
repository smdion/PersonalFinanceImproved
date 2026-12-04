/* eslint-disable no-restricted-syntax -- as unknown as casts required to build minimal EngineDecumulationYear fixtures without satisfying every unrelated field of the full engine type */
import { describe, it, expect } from "vitest";
import {
  formatDiscretionaryTierBreakdown,
  formatRmdDivisorDetail,
  buildWithdrawalStrategyNarrative,
} from "@/lib/pure/advice/report/withdrawal-strategy-narrative";
import type { EngineDecumulationYear } from "@/lib/pure/engine/types/index";

const noopDeflate = (v: number) => v;

/** A decumulation year with only the fields the narrative reads. */
function decumYear(
  overrides: Omit<Partial<EngineDecumulationYear>, "config"> & {
    config?: Partial<EngineDecumulationYear["config"]>;
  } = {},
): EngineDecumulationYear {
  return {
    year: 2040,
    age: 65,
    phase: "decumulation",
    config: {},
    ...overrides,
  } as unknown as EngineDecumulationYear;
}

describe("formatDiscretionaryTierBreakdown / formatRmdDivisorDetail (moved, unchanged behavior)", () => {
  it("still formats a discretionary tier breakdown", () => {
    const result = formatDiscretionaryTierBreakdown([
      { source: "roth", costRate: 0, amount: 1000 },
    ]);
    expect(result).toContain("$1,000.00 Roth");
    expect(result).toContain("cheapest available");
  });

  it("still formats an RMD divisor detail", () => {
    const result = formatRmdDivisorDetail(
      { rmdDivisor: 25.5, priorYearEndTradBalance: 100000 },
      noopDeflate,
      2040,
    );
    expect(result).toContain("÷ 25.5");
  });
});

describe("formatDiscretionaryTierBreakdown — 'why this rate' explanations (found live, 2026-08-31: a household asked why Roth showed as cheaper than Brokerage)", () => {
  it("explains a $0-cost Roth entry as either tax-free basis OR 0%-bracket growth, not a flat claim of either", () => {
    const result = formatDiscretionaryTierBreakdown([
      { source: "roth", costRate: 0, amount: 1000 },
    ])!;
    expect(result).toMatch(/already-taxed Roth contributions/i);
    expect(result).toMatch(/Roth growth taxed at your current 0% bracket/i);
  });

  it("explains a $0-cost Brokerage entry as the 0% capital-gains room, not ambiguous like Roth", () => {
    const result = formatDiscretionaryTierBreakdown([
      { source: "brokerage", costRate: 0, amount: 1000 },
    ])!;
    expect(result).toMatch(/0% capital-gains bracket/i);
  });

  it("explains a brokerage cost that rounds to 0¢ as untaxed, not as 0¢ of tax", () => {
    const result = formatDiscretionaryTierBreakdown([
      { source: "brokerage", costRate: 0.0004, amount: 1000 },
    ])!;
    expect(result).toMatch(/0% capital-gains bracket/i);
    expect(result).not.toMatch(/0¢/);
  });

  it("explains a nonzero Roth entry as tax per dollar on growth, distinct from tax-free contributions", () => {
    const result = formatDiscretionaryTierBreakdown([
      { source: "roth", costRate: 0.12, amount: 1000 },
    ])!;
    expect(result).toMatch(/about 12¢ of tax per dollar drawn/);
    expect(result).toMatch(/not your tax-free contributions/i);
  });

  it("explains a nonzero HSA entry as a non-medical withdrawal's tax per dollar", () => {
    const result = formatDiscretionaryTierBreakdown([
      { source: "hsa", costRate: 0.222, amount: 1000 },
    ])!;
    expect(result).toMatch(/about 22\.2¢ of tax per dollar drawn/);
    expect(result).toMatch(/non-medical HSA withdrawal/i);
  });

  it("states a brokerage entry's cost per dollar withdrawn, not a rate on its gains", () => {
    const result = formatDiscretionaryTierBreakdown([
      { source: "brokerage", costRate: 0.141, amount: 1000 },
    ])!;
    expect(result).toMatch(
      /about 14\.1¢ of tax per dollar drawn, on its long-term gains/,
    );
  });

  it("labels an LTCG-plus-NIIT rate as including the Medicare surtax", () => {
    const result = formatDiscretionaryTierBreakdown([
      {
        source: "brokerage",
        costRate: 0.15 + 0.038,
        amount: 1000,
        includesNiit: true,
      },
    ])!;
    expect(result).toMatch(/Medicare surtax/i);
    expect(result).toMatch(/18\.8¢/);
  });

  it("reads the surtax from the tier, not the number (rates are editable)", () => {
    // 18.8% without the flag is a capital-gains rate someone set, not NIIT.
    const result = formatDiscretionaryTierBreakdown([
      { source: "brokerage", costRate: 0.188, amount: 1000 },
    ])!;
    expect(result).not.toMatch(/Medicare surtax/i);
    expect(result).toMatch(/about 18\.8¢ of tax per dollar drawn, on its/);
  });
});

describe("buildWithdrawalStrategyNarrative", () => {
  it("mentions both bracket-filling and RMDs when the household has RMD years and discretionary years", () => {
    const years = [
      decumYear({
        year: 2040,
        rmdDivisor: 25.5,
        priorYearEndTradBalance: 200000,
      }),
      decumYear({
        year: 2041,
        discretionaryTierBreakdown: [
          { source: "brokerage", costRate: 0.15, amount: 5000 },
        ],
      }),
    ];
    const section = buildWithdrawalStrategyNarrative(years, noopDeflate);
    expect(section.narrative).toMatch(/tax bracket/i);
    expect(section.narrative).toMatch(/IRS requires distributions/i);
    expect(section.highlights.length).toBeGreaterThan(0);
  });

  it("does not mention RMDs for a pre-RMD-age household (no RMD years at all)", () => {
    const years = [decumYear({ year: 2040 })];
    const section = buildWithdrawalStrategyNarrative(years, noopDeflate);
    expect(section.narrative).not.toMatch(
      /required minimum distribution|IRS requires/i,
    );
  });

  it("includes an RMD highlight only for the first year with real divisor detail, not every year", () => {
    const years = [
      decumYear({ year: 2040 }), // no RMD fields
      decumYear({
        year: 2041,
        rmdDivisor: 25.5,
        priorYearEndTradBalance: 200000,
      }),
      decumYear({
        year: 2042,
        rmdDivisor: 24.6,
        priorYearEndTradBalance: 190000,
      }),
    ];
    const section = buildWithdrawalStrategyNarrative(years, noopDeflate);
    const rmdHighlights = section.highlights.filter((h) =>
      /Required Minimum/.test(h.detail),
    );
    expect(rmdHighlights).toHaveLength(1);
    expect(rmdHighlights[0]!.year).toBe(2041);
  });

  it("produces no highlights and a generic narrative for a household with neither RMDs nor discretionary withdrawals", () => {
    const years = [decumYear({ year: 2040 })];
    const section = buildWithdrawalStrategyNarrative(years, noopDeflate);
    expect(section.highlights).toHaveLength(0);
    expect(section.narrative.length).toBeGreaterThan(0);
  });

  it("names the actual configured bracket-fill rate and explains why that rate, not just 'your target bracket'", () => {
    const years = [
      decumYear({ year: 2040, config: { rothBracketTarget: 0.22 } }),
    ];
    const section = buildWithdrawalStrategyNarrative(years, noopDeflate);
    expect(section.narrative).toMatch(/22% tax bracket/);
    expect(section.narrative).toMatch(/Required Minimum Distribution/i);
    expect(section.narrative).toMatch(/avoids paying a higher rate today/i);
  });

  it("omits the bracket-rate explanation when no bracket target is configured for any year", () => {
    const years = [decumYear({ year: 2040, config: {} })];
    const section = buildWithdrawalStrategyNarrative(years, noopDeflate);
    expect(section.narrative).not.toMatch(/tax bracket before drawing/i);
  });

  it("uses the first year that has a configured bracket target, even if earlier years don't", () => {
    const years = [
      decumYear({ year: 2040, config: {} }),
      decumYear({ year: 2041, config: { rothBracketTarget: 0.12 } }),
    ];
    const section = buildWithdrawalStrategyNarrative(years, noopDeflate);
    expect(section.narrative).toMatch(/12% tax bracket/);
  });

  it("folds in the full numeric bracket-optimizer comparison when a real optimizer result is passed, not just the qualitative fallback", () => {
    const years = [
      decumYear({ year: 2040, config: { rothBracketTarget: 0.22 } }),
    ];
    const bracketOptimizerResult = {
      recommendedTarget: 0.12,
      currentTarget: 0.22,
      candidates: [
        {
          target: 0.12,
          netCost: 3000,
          shortfallScore: 0,
          depleted: false,
          lifetimeTax: 0,
          traditionalEnd: 0,
        },
        {
          target: 0.22,
          netCost: 5000,
          shortfallScore: 0,
          depleted: false,
          lifetimeTax: 0,
          traditionalEnd: 0,
        },
      ],
    };
    const section = buildWithdrawalStrategyNarrative(
      years,
      noopDeflate,
      bracketOptimizerResult,
    );
    expect(section.narrative).toMatch(/12% scores as the lower-cost choice/);
    expect(section.narrative).toMatch(/\$2,000\.00 less/);
    expect(section.narrative).not.toMatch(/avoids paying a higher rate today/i);
  });

  it("folds the bracket-ceiling math into the narrative when the bracket-target year has a standardDeduction, using that SAME year's own bracketRoom/standardDeduction", () => {
    // standardDeduction comes off the per-year engine field (the grown
    // value, bracket-growth.ts): a plan-level ungrown value paired with a
    // grown bracketRoom would disagree in any year past the tax data's own
    // vintage.
    const years = [
      decumYear({
        year: 2040,
        config: { rothBracketTarget: 0.22 },
        bracketRoom: {
          incomeCeiling: 75000,
          otherTaxableIncome: 15000,
          traditionalCap: 60000,
        },
        taxableSS: 15000,
        standardDeduction: 32200,
      }),
    ];
    const section = buildWithdrawalStrategyNarrative(years, noopDeflate);
    expect(section.narrative).toMatch(
      /bracket's ceiling sits at about \$75,000\.00 in gross income/,
    );
    expect(section.narrative).toMatch(/\$32,200\.00 standard deduction/);
  });

  it("deflates bracketRoom and standardDeduction before handing them to the math sentence", () => {
    // Every other figure in this narrative is deflated (the discretionary
    // tier detail below, RMD divisor balances), so a bracket-target year
    // 15-25 years into decumulation must print today's dollars too. A
    // halving deflate shows it: the sentence prints half of each input.
    const halvingDeflate = (v: number) => v / 2;
    const years = [
      decumYear({
        year: 2040,
        config: { rothBracketTarget: 0.22 },
        bracketRoom: {
          incomeCeiling: 75000,
          otherTaxableIncome: 15000,
          traditionalCap: 60000,
        },
        taxableSS: 15000,
        standardDeduction: 32200,
      }),
    ];
    const section = buildWithdrawalStrategyNarrative(years, halvingDeflate);
    // Each figure halved: ceiling 37,500, other income 7,500, room 30,000.
    expect(section.narrative).toMatch(
      /ceiling sits at about \$37,500\.00 in gross income/,
    );
    expect(section.narrative).toMatch(/this year is \$7,500\.00/);
    expect(section.narrative).toMatch(
      /That leaves \$30,000\.00 for Traditional withdrawals/,
    );
    expect(section.narrative).toMatch(/\$16,100\.00 standard deduction/);
    // Never the raw nominal figures.
    expect(section.narrative).not.toMatch(/\$60,000\.00/);
    expect(section.narrative).not.toMatch(/\$32,200\.00/);
  });

  it("omits the bracket-ceiling math when the bracket-target year has no standardDeduction", () => {
    const years = [
      decumYear({
        year: 2040,
        config: { rothBracketTarget: 0.22 },
        bracketRoom: {
          incomeCeiling: 75000,
          otherTaxableIncome: 15000,
          traditionalCap: 60000,
        },
        taxableSS: 15000,
      }),
    ];
    const section = buildWithdrawalStrategyNarrative(years, noopDeflate);
    expect(section.narrative).not.toMatch(/bracket's ceiling sits at/);
  });

  it("folds the discretionary-capacity math into the first discretionary-year highlight, reproducing the live crowd-out scenario", () => {
    const years = [
      decumYear({
        year: 2041,
        config: { discretionaryWithdrawalOrder: "brokerage_first" },
        rothBasisCapacity: 30000,
        brokerageZeroLtcgCapacity: 0,
        rmdOverrodeRouting: false,
        discretionaryTierBreakdown: [
          { source: "roth", costRate: 0, amount: 10854.07 },
          { source: "roth", costRate: 0.12, amount: 17678.07 },
        ],
      }),
    ];
    const section = buildWithdrawalStrategyNarrative(years, noopDeflate);
    const highlight = section.highlights.find((h) => h.year === 2041)!;
    expect(highlight.detail).toMatch(
      /\$0\.00 you could have drawn from brokerage at 0% federal tax/,
    );
    expect(highlight.detail).toMatch(
      /\$10,854\.07 came from tax-free Roth and \$0\.00 from brokerage/,
    );
  });

  it("omits the discretionary-capacity math when rothBasisCapacity/brokerageZeroLtcgCapacity aren't on the year (e.g. waterfall/percentage mode)", () => {
    const years = [
      decumYear({
        year: 2041,
        config: { discretionaryWithdrawalOrder: "roth_first" },
        discretionaryTierBreakdown: [
          { source: "brokerage", costRate: 0.15, amount: 5000 },
        ],
      }),
    ];
    const section = buildWithdrawalStrategyNarrative(years, noopDeflate);
    const highlight = section.highlights.find((h) => h.year === 2041)!;
    expect(highlight.detail).not.toMatch(/Discretionary Withdrawal Order/);
    expect(highlight.detail).not.toMatch(/room in the 0% capital-gains/);
  });

  it("omits the discretionary-capacity math in an RMD-override year, since the capacity would overstate the real room", () => {
    const years = [
      decumYear({
        year: 2041,
        config: { discretionaryWithdrawalOrder: "roth_first" },
        rothBasisCapacity: 30000,
        brokerageZeroLtcgCapacity: 31000,
        rmdOverrodeRouting: true,
        discretionaryTierBreakdown: [
          { source: "roth", costRate: 0, amount: 20000 },
        ],
      }),
    ];
    const section = buildWithdrawalStrategyNarrative(years, noopDeflate);
    const highlight = section.highlights.find((h) => h.year === 2041)!;
    expect(highlight.detail).not.toMatch(/Discretionary Withdrawal Order/);
  });
});
