import { describe, it, expect } from "vitest";
import {
  DEFAULT_CHECKPOINT_SOURCE,
  DEFAULT_SAVINGS_TARGET_SOURCE,
} from "@/lib/config/milestones";
import {
  currentFooStep,
  evaluateMilestones,
  milestoneTimeline,
  nextUpMilestones,
  parseMilestoneSettings,
  sinceLastYear,
  type MilestoneInput,
  type MilestoneResult,
} from "@/lib/pure/advice/milestones/milestones";
import { classesUnderTarget } from "@/lib/pure/advice/milestones/investing";
import { extraPrincipalToPayOffBy } from "@/lib/pure/advice/milestones/housing";
import type { MilestoneDebt } from "@/lib/pure/advice/milestones/milestones";
import {
  firstReachedYear,
  incomeMultipleTarget,
  inflateTarget,
  meetsMoneyGuyRate,
  meetsRateTarget,
  projectedFiYear,
} from "@/lib/pure/advice/milestones/milestones.shared";
import {
  buildMilestoneInput,
  milestoneHoldings,
  megaBackdoorRoom,
  milestoneLimits,
  matchShortfalls,
  retirementUnlimitedContributions,
  milestoneProjectionYears,
  milestoneYearFromHistory,
} from "@/lib/pure/advice/milestones/input";
import { calculateEFund } from "@/lib/pure/savings/efund";
import {
  FIDELITY_CHECKPOINTS,
  MONEY_GUY_CHECKPOINTS,
} from "@/lib/config/milestones";
import {
  makeInput,
  makeProjection,
  makeSavings,
  makeYear,
} from "../../../fixtures/milestones";

function byId(results: MilestoneResult[], id: string): MilestoneResult {
  const r = results.find((x) => x.id === id);
  if (!r) throw new Error(`no result ${id}`);
  return r;
}
const run = (overrides: Partial<MilestoneInput> = {}) =>
  evaluateMilestones(makeInput(overrides));

describe("incomeMultipleTarget", () => {
  it("glides from 0× at 22 through Money Guy's checkpoints", () => {
    expect(incomeMultipleTarget(MONEY_GUY_CHECKPOINTS, 22)).toBe(0);
    expect(incomeMultipleTarget(MONEY_GUY_CHECKPOINTS, 26)).toBeCloseTo(0.5);
    expect(incomeMultipleTarget(MONEY_GUY_CHECKPOINTS, 30)).toBe(1);
    expect(incomeMultipleTarget(MONEY_GUY_CHECKPOINTS, 35)).toBeCloseTo(2);
    // Money Guy, "Net worth by age, 2025 edition": 6.5× at 50
    // (answer-key household/C118).
    expect(incomeMultipleTarget(MONEY_GUY_CHECKPOINTS, 50)).toBeCloseTo(6.5);
    expect(incomeMultipleTarget(MONEY_GUY_CHECKPOINTS, 70)).toBe(20);
  });

  it("reads Fidelity's table the same way", () => {
    expect(incomeMultipleTarget(FIDELITY_CHECKPOINTS, 40)).toBe(3);
    expect(incomeMultipleTarget(FIDELITY_CHECKPOINTS, 63.5)).toBeCloseTo(9);
    expect(incomeMultipleTarget(FIDELITY_CHECKPOINTS, 18)).toBe(0);
  });
});

describe("projectedFiYear", () => {
  const flatGrowth = (rate: number) =>
    Array.from({ length: 30 }, (_, i) => ({
      year: 2026 + i,
      age: 40 + i,
      liquid: 1_400_000 * Math.pow(1 + rate, i),
      salary: null,
      contributions: null,
    }));

  it("finds the first future year the projection covers the FI number", () => {
    expect(projectedFiYear(flatGrowth(0.02), 1_500_000, 0, 2026)).toEqual({
      year: 2030,
      age: 44,
    });
  });

  it("grows the FI number with inflation, since the projection is nominal", () => {
    // 2% growth never catches a target growing 3% a year.
    expect(projectedFiYear(flatGrowth(0.02), 1_500_000, 0.03, 2026)).toBeNull();
  });

  it("grows the FI number at the engine's rate: a stored 30% is held at 20%", () => {
    // 25% growth from $1.4M passes $1.5M grown 20% a year in 2028 ($2.1875M vs $2.16M).
    const at20 = { year: 2028, age: 42 };
    expect(projectedFiYear(flatGrowth(0.25), 1_500_000, 0.2, 2026)).toEqual(
      at20,
    );
    expect(projectedFiYear(flatGrowth(0.25), 1_500_000, 0.3, 2026)).toEqual(
      at20,
    );
  });

  it("returns null without an FI number", () => {
    expect(projectedFiYear(flatGrowth(0.05), 0, 0.03, 2026)).toBeNull();
  });
});

describe("history helpers", () => {
  it("firstReachedYear can leave out the still-accruing current year", () => {
    const years = [
      makeYear({ year: 2025, isCurrent: false, liquid: 90_000 }),
      makeYear({ year: 2026, isCurrent: true, liquid: 120_000 }),
    ];
    expect(firstReachedYear(years, (y) => y.liquid >= 100_000)).toBe(2026);
    expect(
      firstReachedYear(years, (y) => y.liquid >= 100_000, false),
    ).toBeNull();
  });

  it("inflateTarget compounds between years", () => {
    expect(inflateTarget(100, 2026, 2028, 0.1)).toBeCloseTo(121);
    expect(inflateTarget(100, 2026, 2025, 0.1)).toBeCloseTo(90.909, 2);
  });
});

describe("wealth journey", () => {
  it("dates the first $100k from history", () => {
    const r = byId(run(), "first100k");
    expect(r.status).toBe("reached");
    expect(r.reachedYear).toBe(2024);
    expect(r.note).toBe("By 2024 (first year on record)");
    expect(r.achievements).toEqual([{ year: 2024, label: "Your first $100k" }]);
  });

  it("keeps a reached date when the figure has since dipped below", () => {
    const input = makeInput();
    input.years[1] = { ...input.years[1]!, liquid: 120_000 };
    input.years[0] = { ...input.years[0]!, liquid: 80_000 };
    input.years[2] = { ...input.years[2]!, liquid: 95_000 };
    const r = byId(evaluateMilestones(input), "first100k");
    expect(r.status).toBe("reached");
    expect(r.reachedYear).toBe(2025);
    expect(r.note).toBe("Reached 2025 · currently below");
  });

  it("projects the liquid millionaire year", () => {
    const r = byId(run(), "liquidMillionaire");
    // 300k × 1.1^n ≥ 1M → n = 13
    expect(r.status).toBe("onTrack");
    expect(r.expectedYear).toBe(2039);
    expect(r.progress).toBeCloseTo(0.3);
    expect(r.nextStep).toBe("$700,000.00 to go");
  });

  it("is behind when the projection never gets there", () => {
    const r = byId(
      run({
        projection: {
          years: makeProjection(2026, 300_000, 0),
          inflationRate: 0.03,
        },
      }),
      "liquidMillionaire",
    );
    expect(r.status).toBe("behind");
    expect(r.note).toBe("Not reached in the projection");
  });

  it("judges 'investments save harder' on a finalized year's recorded gain", () => {
    const input = makeInput();
    // No recorded gain: a big balance alone doesn't count for a past year.
    input.years[1] = { ...input.years[1]!, liquid: 500_000 };
    expect(
      byId(evaluateMilestones(input), "investmentsSaveHarder").reachedYear,
    ).toBeNull();
    // 2025 gained 40k vs 38k saved (napkin on 240k would be 19.2k).
    input.years[1] = { ...input.years[1]!, liquid: 240_000, gain: 40_000 };
    const r = byId(evaluateMilestones(input), "investmentsSaveHarder");
    expect(r.status).toBe("reached");
    expect(r.reachedYear).toBe(2025);
    expect(r.headline).toBe("2025: $40,000.00 growth vs $38,000.00 saved");
    expect(r.achievements).toEqual([
      { year: 2025, label: "Investments save harder than you" },
    ]);
  });

  it("stays reached after a weaker year, and says it's currently below", () => {
    const input = makeInput();
    input.years[0] = { ...input.years[0]!, gain: 36_000 }; // vs 35k: met
    input.years[1] = { ...input.years[1]!, gain: 20_000 }; // vs 38k: not
    const r = byId(evaluateMilestones(input), "investmentsSaveHarder");
    expect(r.status).toBe("reached");
    expect(r.reachedYear).toBe(2024);
    expect(r.note).toContain("currently below");
  });

  it("never stamps the current year reached — on pace until it's finalized", () => {
    const input = makeInput();
    // Now: 600k × 8% = 48k ≥ 38k saved, but the year isn't over.
    input.years[2] = { ...input.years[2]!, liquid: 600_000 };
    const r = byId(evaluateMilestones(input), "investmentsSaveHarder");
    expect(r.status).toBe("onTrack");
    expect(r.reachedYear).toBeNull();
    expect(r.achievements).toEqual([]);
    expect(r.expectedYear).toBe(2026);
    expect(r.note).toBe(
      "On pace for 2026 · counts once it's finalized in Performance",
    );
    const pay = byId(
      evaluateMilestones({
        ...input,
        years: input.years.map((y) =>
          y.isCurrent ? { ...y, liquid: 2_000_000 } : y,
        ),
      }),
      "moneyWorksHarder",
    );
    expect(pay.status).toBe("onTrack");
    expect(pay.reachedYear).toBeNull();
  });

  it("judges 'money works harder' on a finalized year's gain vs its pay", () => {
    const input = makeInput();
    input.years[1] = { ...input.years[1]!, gain: 160_000 };
    const r = byId(evaluateMilestones(input), "moneyWorksHarder");
    expect(r.status).toBe("reached");
    expect(r.reachedYear).toBe(2025);
    expect(r.headline).toBe("2025: $160,000.00 growth vs $150,000.00 pay");
  });

  it("projects 'money works harder' against projected pay", () => {
    const r = byId(run(), "moneyWorksHarder");
    // 300k × 1.1^n × 8% ≥ 150k → liquid ≥ 1.875M → n = 20
    expect(r.status).toBe("onTrack");
    expect(r.expectedYear).toBe(2046);
  });

  it("FI is on pace from the projection with an inflating target", () => {
    const r = byId(run(), "fi");
    expect(r.status).toBe("onTrack");
    // 300k × 1.1^n ≥ 1.5M × 1.03^n → n = 25
    expect(r.expectedYear).toBe(2051);
    expect(r.short).toMatch(/^On pace for \d{4}$/);
  });

  it("journey milestones are unknown, not on track, without a projection", () => {
    const results = run({ projection: null });
    expect(byId(results, "liquidMillionaire").status).toBe("unknown");
    expect(byId(results, "moneyWorksHarder").status).toBe("unknown");
    // Still shows how far along it is.
    expect(byId(results, "liquidMillionaire").progress).toBeCloseTo(0.3);
    expect(nextUpMilestones(results).length).toBeGreaterThan(0);
  });

  it("FI counts as reached only while today's figure is there", () => {
    const input = makeInput();
    input.years[1] = { ...input.years[1]!, fiProgress: 1.05 };
    const dipped = byId(evaluateMilestones(input), "fi");
    expect(dipped.status).toBe("onTrack");
    expect(dipped.note).toContain("Reached 2025 · currently below");
    expect(dipped.achievements).toEqual([
      { year: 2025, label: "Financial independence" },
    ]);
    input.years[2] = { ...input.years[2]!, fiProgress: 1.02 };
    expect(byId(evaluateMilestones(input), "fi")).toMatchObject({
      status: "reached",
      reachedYear: 2025,
    });
  });

  it("FI is unknown without a projection and flagged when never reached", () => {
    expect(byId(run({ projection: null }), "fi").status).toBe("unknown");
    const never = byId(
      run({
        projection: {
          years: makeProjection(2026, 300_000, 0),
          inflationRate: 0.03,
        },
      }),
      "fi",
    );
    expect(never.status).toBe("behind");
    expect(never.alert).toBe(true);
  });
});

describe("wealth formula", () => {
  const score = (wealthScore: number) => {
    const input = makeInput();
    input.years[2] = { ...input.years[2]!, wealthScore };
    return byId(evaluateMilestones(input), "wealthFormula");
  };

  it("uses the book's bands: UAW at ½ or less is an alert", () => {
    expect(score(0.4)).toMatchObject({ status: "behind", alert: true });
    expect(score(0.5).alert).toBe(true);
    expect(score(0.8)).toMatchObject({ status: "behind", alert: false });
    expect(score(1.5)).toMatchObject({ status: "onTrack", alert: false });
    expect(score(2.2)).toMatchObject({ status: "reached", reachedYear: 2026 });
  });

  it("says how much net worth makes PAW", () => {
    // net worth 400k at 1.25 → expected 320k → PAW at 640k
    expect(score(1.25).nextStep).toBe(
      "PAW at $640,000.00 net worth — $240,000.00 to go",
    );
  });
});

describe("income-multiple checkpoints", () => {
  it("compares liquid ÷ income with the age target and dates checkpoints", () => {
    const r = byId(run(), "moneyGuyCheckpoints");
    // 300k / 150k = 2.0 at 35, target 2.0
    expect(r.status).toBe("onTrack");
    expect(r.achievements).toEqual([{ year: 2024, label: "1.0× income" }]);
    expect(r.note).toContain("next 3.0× by 40");
    expect(r.expectedYear).toBe(2031);
  });

  it("shows only the household's chosen table", () => {
    const ids = run().map((r) => r.id);
    expect(ids).toContain("moneyGuyCheckpoints");
    expect(ids).not.toContain("fidelityCheckpoints");
    const fidelityIds = run({ checkpointSource: "fidelity" }).map((r) => r.id);
    expect(fidelityIds).toContain("fidelityCheckpoints");
    expect(fidelityIds).not.toContain("moneyGuyCheckpoints");
  });

  it("Fidelity counts retirement accounts only", () => {
    const r = byId(
      run({ checkpointSource: "fidelity" }),
      "fidelityCheckpoints",
    );
    // 220k / 150k = 1.47 at 35 vs 2.0
    expect(r.status).toBe("behind");
    expect(r.achievements.map((a) => a.label)).toEqual([
      "1.0× income (Fidelity)",
    ]);
  });

  it("Fidelity shows a year with no retirement split as not known, never as $0", () => {
    const base = makeInput().years;
    const unsplit = { retirement: null, brokerage: null };
    const nowUnknown = byId(
      run({
        checkpointSource: "fidelity",
        years: [base[0]!, base[1]!, { ...base[2]!, ...unsplit }],
      }),
      "fidelityCheckpoints",
    );
    expect(nowUnknown).toMatchObject({ status: "unknown", value: null });
    expect(nowUnknown.headline).toContain("not known");
    expect(nowUnknown.note).toContain("2026");
    // A past year it can't read isn't reached; the note names it.
    const pastUnknown = byId(
      run({
        checkpointSource: "fidelity",
        years: [{ ...base[0]!, ...unsplit }, base[1]!, base[2]!],
      }),
      "fidelityCheckpoints",
    );
    expect(pastUnknown.achievements).toEqual([
      { year: 2025, label: "1.0× income (Fidelity)" },
    ]);
    expect(pastUnknown.note).toContain("2024");
    // Money Guy counts liquid investments, which need no split.
    expect(
      byId(
        run({ years: [base[0]!, base[1]!, { ...base[2]!, ...unsplit }] }),
        "moneyGuyCheckpoints",
      ).status,
    ).toBe("onTrack");
  });
});

describe("Financial Order of Operations", () => {
  it("judges each step and finds the one you're on", () => {
    const results = run();
    expect(byId(results, "foo1").status).toBe("unknown");
    expect(byId(results, "foo2").status).toBe("reached");
    expect(byId(results, "foo3").status).toBe("reached");
    expect(byId(results, "foo4").status).toBe("reached");
    expect(byId(results, "foo5").status).toBe("reached");
    expect(byId(results, "foo6")).toMatchObject({
      status: "behind",
      nextStep:
        "Pat 401k: $8,500.00 more reaches the 2026 IRS limit — contribute it this year",
    });
    expect(byId(results, "foo7").status).toBe("behind");
    expect(byId(results, "foo9")).toMatchObject({
      status: "onTrack",
      expectedYear: 2045,
    });
    expect(currentFooStep(results)).toBe(6);
  });

  it("step 6 covers every Retirement-category limit, not just the 401k", () => {
    const r = byId(run(), "foo6");
    // IRA 7,000 + HSA 8,550 + 401k 15,000 of 7,000 + 8,550 + 23,500
    expect(r.headline).toBe(
      "$30,550.00 of $39,050.00 a year of IRS contribution limits used",
    );
    expect(r.nextStep).toBe(
      "Pat 401k: $8,500.00 more reaches the 2026 IRS limit — contribute it this year",
    );
    const portfolioIra = run({
      limits: makeInput().limits!.map((l) =>
        l.label === "IRA" ? { ...l, retirement: false, contributed: 0 } : l,
      ),
    });
    // An IRA kept in Portfolio is step 5's business, not step 6's.
    expect(byId(portfolioIra, "foo6").nextStep).toBe(
      "Pat 401k: $8,500.00 more reaches the 2026 IRS limit — contribute it this year",
    );
    expect(byId(portfolioIra, "foo5").status).toBe("behind");
    expect(byId(run({ retirementUnlimited: 3_000 }), "foo6").note).toBe(
      "Plus $3,000.00 a year into retirement accounts without an IRS limit",
    );
  });

  it("step 6: 25% into Retirement accounts before maxing out completes it", () => {
    const savings = makeSavings({ rate: 0.29, retirementRate: 0.26 });
    const r = byId(run({ savings }), "foo6");
    expect(r.status).toBe("reached");
    expect(r.headline).toBe("Investing 26% for retirement before maxing out");
    // The high-income threshold only decides whether the match counts.
    expect(
      byId(
        run({ savings: { ...savings, matchCounted: false, highIncome: true } }),
        "foo6",
      ).status,
    ).toBe("reached");
    // A rate that rounds to 25% counts.
    expect(
      byId(run({ savings: makeSavings({ retirementRate: 0.249 }) }), "foo6")
        .status,
    ).toBe("reached");
    // Portfolio money is step 7's, not step 6's.
    expect(
      byId(
        run({ savings: makeSavings({ rate: 0.29, retirementRate: 0.24 }) }),
        "foo6",
      ).status,
    ).toBe("behind");
  });

  it("the 25% rule and step 7 count Portfolio money and say what's in it", () => {
    const savings = makeSavings({
      rate: 0.293,
      retirementRate: 0.249,
      matchCounted: false,
      highIncome: true,
    });
    const r = byId(run({ savings }), "savingsRate");
    expect(r.status).toBe("reached");
    expect(r.headline).toBe("Saving 29% of gross pay");
    expect(r.note).toBe(
      "25% into Retirement accounts · employer match left out (pay over $200,000.00)",
    );
    expect(byId(run({ savings }), "foo7").status).toBe("reached");
    expect(meetsMoneyGuyRate(0.244)).toBe(false);
    expect(meetsRateTarget(0.149, 0.15)).toBe(true);
    expect(meetsRateTarget(0.144, 0.15)).toBe(false);
    expect(meetsMoneyGuyRate(0.245)).toBe(true);
  });

  it("flags match left on the table", () => {
    const r = byId(
      run({ match: { captured: 2_000, available: 3_000 } }),
      "foo2",
    );
    expect(r).toMatchObject({
      status: "behind",
      alert: true,
      short: "$1,000.00/yr missed",
    });
  });

  it("treats no match offered as done", () => {
    expect(
      byId(run({ match: { captured: 0, available: 0 } }), "foo2").status,
    ).toBe("reached");
  });

  it("can't judge other debt it has no rates for", () => {
    const input = makeInput();
    input.years[2] = { ...input.years[2]!, otherLiabilities: 2_400 };
    const r = byId(evaluateMilestones(input), "foo3");
    expect(r.status).toBe("unknown");
    expect(r.headline).toBe("$2,400.00 of other debt");
  });

  it("can't judge step 5 without accounts (eligibility is invisible)", () => {
    const r = byId(run({ limits: [] }), "foo5");
    expect(r.status).toBe("unknown");
    expect(r.nextStep).toContain("Roth IRA");
    expect(byId(run({ limits: [] }), "foo6").status).toBe("unknown");
  });

  it("ticked checklist items complete steps 1 and 8", () => {
    const results = run({ checklist: { deductibles: true, prepaid: true } });
    expect(byId(results, "foo1").status).toBe("reached");
    expect(byId(results, "foo8").status).toBe("reached");
  });

  it("every step reached → no current step", () => {
    const results = run({
      checklist: { deductibles: true, prepaid: true },
      limits: [],
      savings: makeSavings({
        rate: 0.3,
        saved: 45_000,
        savedWithMatch: 50_000,
        compensation: 150_000,
        matchCounted: true,
        highIncome: false,
      }),
    }).map((r) => (r.id === "foo5" ? { ...r, status: "reached" as const } : r));
    expect(currentFooStep(results)).toBeNull();
  });
});

describe("saving, safety and home", () => {
  it("savings rate says what closes the gap to 25%", () => {
    const r = byId(run(), "savingsRate");
    expect(r.status).toBe("behind");
    // 25% of 150k = 37.5k; saved 33k → 375/mo
    expect(r.nextStep).toBe(
      "Save $375.00 more a month to reach a 25% savings rate — Pat 401k has $8,500.00 of IRS room this year",
    );
  });

  it("emergency fund: reached at 3 months, alert under 1", () => {
    expect(byId(run({ efundMonths: 3 }), "emergencyFund").status).toBe(
      "reached",
    );
    expect(byId(run({ efundMonths: 4 }), "emergencyFund").note).toBe(
      "6 months is fully stocked",
    );
    expect(byId(run({ efundMonths: 0.5 }), "emergencyFund")).toMatchObject({
      status: "behind",
      alert: true,
    });
    expect(byId(run({ efundMonths: null }), "emergencyFund").status).toBe(
      "unknown",
    );
  });

  it("emergency fund with $0 essentials prompts for essentials, not a goal (H6)", () => {
    const noGoal = byId(run({ efundMonths: null }), "emergencyFund");
    expect(noGoal.headline).toBe("Set up an emergency fund goal");
    const r = byId(
      run({ efundMonths: null, efundEssentialMonthly: 0 }),
      "emergencyFund",
    );
    expect(r.status).toBe("unknown");
    expect(r.headline).toBe(
      "Set your essential expenses to measure the emergency fund",
    );
  });

  it("protection checklist is due in your 40s", () => {
    expect(byId(run(), "protection").status).toBe("onTrack");
    const input = makeInput();
    input.years[2] = { ...input.years[2]!, age: 42 };
    expect(byId(evaluateMilestones(input), "protection").status).toBe("behind");
    expect(
      byId(
        run({
          checklist: { will: true, termLife: true, healthDirective: true },
        }),
        "protection",
      ).status,
    ).toBe("reached");
  });

  it("3/5/25 housing bands", () => {
    const at = (cost: number) =>
      byId(
        run({
          mortgage: {
            active: true,
            monthlyHousingCost: cost,
            payoffYear: 2045,
          },
        }),
        "housing",
      ).status;
    expect(at(2_500)).toBe("reached"); // 20%
    expect(at(3_500)).toBe("onTrack"); // 28%
    expect(at(4_000)).toBe("behind"); // 32%
    expect(byId(run({ mortgage: null }), "housing").status).toBe("unknown");
  });

  it("a balance still owed is never read as paid off", () => {
    // Loan details missing, but the year's figures still carry a balance.
    const results = run({ mortgage: null });
    expect(byId(results, "paidOffHome").status).not.toBe("reached");
    expect(byId(results, "foo9").status).toBe("onTrack");
  });

  it("housing and paid-off home agree when a balance has no active loan", () => {
    const results = run({ mortgage: null });
    // Not "No mortgage on file" while the paid-off row says one is owed.
    expect(byId(results, "housing").headline).toBe(
      "Set up the mortgage to judge this",
    );
    expect(byId(results, "paidOffHome").status).not.toBe("reached");
  });

  it("paid-off home by 60", () => {
    expect(byId(run(), "paidOffHome")).toMatchObject({
      status: "onTrack",
      expectedAge: 54,
    });
    expect(
      byId(
        run({
          mortgage: {
            active: true,
            monthlyHousingCost: 2_500,
            payoffYear: 2056,
          },
        }),
        "paidOffHome",
      ).status,
    ).toBe("behind");
    const input = makeInput({
      mortgage: { active: false, monthlyHousingCost: 0, payoffYear: null },
    });
    input.years[2] = { ...input.years[2]!, mortgageBalance: 0 };
    expect(byId(evaluateMilestones(input), "paidOffHome")).toMatchObject({
      status: "reached",
      reachedYear: 2026,
    });
    expect(byId(evaluateMilestones(input), "housing").headline).toBe(
      "Mortgage paid off",
    );
  });

  it("a household that never had a mortgage has none on file", () => {
    const input = makeInput({ mortgage: null });
    input.years = input.years.map((y) => ({ ...y, mortgageBalance: 0 }));
    const results = evaluateMilestones(input);
    expect(byId(results, "housing").headline).toBe("No mortgage on file");
    expect(byId(results, "paidOffHome").headline).toBe("No mortgage on file");
  });
});

describe("investing (Bogleheads)", () => {
  const holdingsInput = (
    classes: { name: string; share: number; targetShare: number | null }[],
    extra: { knownValue?: number; unlinkedValue?: number } = {},
  ) => ({
    coverage: 0.95,
    knownValue: extra.knownValue ?? 100_000,
    unlinkedValue: extra.unlinkedValue ?? 0,
    unlinkedAccountsValue: 0,
    classes,
    expenseRatio: 0.0005,
    costCoverage: 0.9,
    funds: [],
  });
  const holdings = (
    classes: { name: string; share: number; targetShare: number | null }[],
    extra: { knownValue?: number; unlinkedValue?: number } = {},
  ) => run({ holdings: holdingsInput(classes, extra) });

  it("5/25 bands: 5 points absolute or 25% of the target", () => {
    const inBand = holdings([
      { name: "US stocks", share: 0.62, targetShare: 0.6 },
      { name: "Bonds", share: 0.38, targetShare: 0.4 },
    ]);
    expect(byId(inBand, "rebalance").status).toBe("reached");
    // Bonds 5 pts under a 15% target (> 25% of it); Cash 3 pts over 10%.
    const off = holdings([
      { name: "US stocks", share: 0.77, targetShare: 0.75 },
      { name: "Bonds", share: 0.1, targetShare: 0.15 },
      { name: "Cash", share: 0.13, targetShare: 0.1 },
    ]);
    const r = byId(off, "rebalance");
    expect(r.status).toBe("behind");
    expect(r.headline).toBe(
      "2 asset classes outside the rebalancing band: Bonds 5.0 pts under target · Cash 3.0 pts over target",
    );
  });

  it("says what to move, in this household's dollars", () => {
    // A $1M household, 10 pts heavy in stocks, short on two bond classes.
    const r = byId(
      holdings(
        [
          { name: "Stocks", share: 0.7, targetShare: 0.6 },
          { name: "Bonds", share: 0.24, targetShare: 0.3 },
          { name: "TIPS", share: 0.06, targetShare: 0.1 },
        ],
        { knownValue: 1_000_000 },
      ),
      "rebalance",
    );
    expect(r.nextStep).toBe(
      "Rebalance about $100k: sell Stocks; buy $60k Bonds and $40k TIPS",
    );
    expect(r.impact?.amount).toBeCloseTo(100_000, 2);
    // The same mix in a $50k household scales with it.
    const small = byId(
      holdings(
        [
          { name: "Stocks", share: 0.7, targetShare: 0.6 },
          { name: "Bonds", share: 0.3, targetShare: 0.4 },
        ],
        { knownValue: 50_000 },
      ),
      "rebalance",
    );
    expect(small.nextStep).toBe(
      "Rebalance about $5k: sell Stocks; buy $5k Bonds",
    );
  });

  it("once triggered, every class goes back to its target", () => {
    // Stocks trip the band; TIPS (4% target, 4 pts under) and Cash don't on
    // their own, but the rebalance brings them back too. Tiny gaps are left.
    const r = byId(
      holdings(
        [
          { name: "Stocks", share: 0.7, targetShare: 0.6 },
          { name: "Bonds", share: 0.244, targetShare: 0.3 },
          { name: "TIPS", share: 0, targetShare: 0.04 },
          { name: "Cash", share: 0.056, targetShare: 0.058 },
        ],
        { knownValue: 1_000_000 },
      ),
      "rebalance",
    );
    expect(r.headline).toBe(
      "2 asset classes outside the rebalancing band: Stocks 10.0 pts over target · Bonds 5.6 pts under target",
    );
    expect(r.nextStep).toBe(
      "Rebalance about $100k: sell Stocks; buy $56k Bonds and $40k TIPS",
    );
  });

  it("one amount for the move: buys larger than sells set it, and it matches the impact", () => {
    // Cash under the minimum move is left out of the sells: sells $96k,
    // buys $100k.
    const r = byId(
      holdings(
        [
          { name: "Stocks", share: 0.696, targetShare: 0.6 },
          { name: "Bonds", share: 0.2, targetShare: 0.3 },
          { name: "Cash", share: 0.104, targetShare: 0.1 },
        ],
        { knownValue: 1_000_000 },
      ),
      "rebalance",
    );
    expect(r.nextStep).toBe(
      "Rebalance about $100k: sell Stocks; buy $100k Bonds",
    );
    expect(r.impact?.amount).toBeCloseTo(100_000, 2);
  });

  it("lists several classes as a sentence", () => {
    const r = byId(
      holdings(
        [
          { name: "A", share: 0.7, targetShare: 0.6 },
          { name: "B", share: 0.13, targetShare: 0.12 },
          { name: "C", share: 0.03, targetShare: 0.02 },
          { name: "D", share: 0.07, targetShare: 0.13 },
          { name: "E", share: 0.04, targetShare: 0.07 },
          { name: "F", share: 0.03, targetShare: 0.06 },
        ],
        { knownValue: 1_000_000 },
      ),
      "rebalance",
    );
    expect(r.nextStep).toBe(
      "Rebalance about $120k: sell A, B and C; buy $60k D, $30k E and $30k F",
    );
  });

  it("a small target is judged on the 5-point band alone", () => {
    // 0.4 pts over a 1.4% cash target is >25% of it, but under 5 points.
    const r = byId(
      holdings([
        { name: "Stocks", share: 0.6, targetShare: 0.6 },
        { name: "Bonds", share: 0.386, targetShare: 0.386 },
        { name: "Cash", share: 0.018, targetShare: 0.014 },
      ]),
      "rebalance",
    );
    expect(r.status).toBe("reached");
  });

  it("says when holdings aren't linked to an asset class", () => {
    const r = byId(
      holdings([{ name: "Stocks", share: 0.6, targetShare: 0.6 }], {
        unlinkedValue: 16_000,
      }),
      "rebalance",
    );
    expect(r.note).toBe(
      "$16,000.00 of holdings aren't linked to an asset class and aren't counted — link them on Benchmarks",
    );
  });

  it("low cost at or under 0.20%", () => {
    expect(byId(holdings([]), "lowCost").status).toBe("reached");
    const pricey = run({
      holdings: { ...holdingsInput([]), expenseRatio: 0.006 },
    });
    expect(byId(pricey, "lowCost").status).toBe("behind");
  });

  it("needs enough linked holdings", () => {
    const thin = run({
      holdings: {
        ...holdingsInput([{ name: "US", share: 1, targetShare: 0.6 }]),
        coverage: 0.5,
        costCoverage: 0.5,
      },
    });
    expect(byId(thin, "rebalance").status).toBe("unknown");
    expect(byId(thin, "lowCost").status).toBe("unknown");
    expect(byId(run(), "rebalance").status).toBe("unknown");
  });
});

describe("custom goals", () => {
  const goal = {
    id: "g1",
    label: "Half a million invested",
    metric: "liquid" as const,
    target: 500_000,
    todaysDollars: false,
    setYear: 2026,
  };

  it("projects a nominal goal", () => {
    const r = byId(run({ customGoals: [goal] }), "custom:g1");
    expect(r).toMatchObject({
      group: "custom",
      source: "custom",
      status: "onTrack",
    });
    // 300k × 1.1^n ≥ 500k → n = 6
    expect(r.expectedYear).toBe(2032);
  });

  it("grows a today's-dollars goal with inflation", () => {
    const r = byId(
      run({ customGoals: [{ ...goal, todaysDollars: true }] }),
      "custom:g1",
    );
    // 300k × 1.1^n ≥ 500k × 1.03^n → n = 8
    expect(r.expectedYear).toBe(2034);
  });

  it("dates a reached goal from history", () => {
    const r = byId(
      run({ customGoals: [{ ...goal, target: 200_000 }] }),
      "custom:g1",
    );
    expect(r).toMatchObject({ status: "reached", reachedYear: 2025 });
  });

  it("a retirement or brokerage goal shows a year with no split as not known", () => {
    const base = makeInput().years;
    const years = [
      base[0]!,
      base[1]!,
      { ...base[2]!, retirement: null, brokerage: null },
    ];
    for (const metric of ["retirement", "brokerage"] as const) {
      const r = byId(
        run({ years, customGoals: [{ ...goal, metric, target: 400_000 }] }),
        "custom:g1",
      );
      expect(r).toMatchObject({
        status: "unknown",
        value: null,
        progress: null,
      });
      expect(r.headline).toContain("not known");
      expect(r.note).toContain("2026");
    }
    // A liquid goal needs no split.
    expect(byId(run({ years, customGoals: [goal] }), "custom:g1").status).toBe(
      "onTrack",
    );
  });

  it("an invested goal leaves cash out, in history and the projection", () => {
    // Now: 300k liquid, 30k of it cash → 270k invested; 2025: 240k → 210k.
    const reached = { ...goal, target: 230_000 };
    expect(byId(run({ customGoals: [reached] }), "custom:g1").reachedYear).toBe(
      2025,
    );
    const invested = byId(
      run({ customGoals: [{ ...reached, metric: "invested" }] }),
      "custom:g1",
    );
    expect(invested).toMatchObject({ status: "reached", reachedYear: 2026 });
    expect(invested.value).toEqual({ kind: "currency", amount: 270_000 });
    // Projected: 300k × 1.1^n less today's 30k cash ≥ 520k → n = 7
    // (liquid alone gets there at n = 6).
    const target = { ...goal, target: 520_000 };
    expect(byId(run({ customGoals: [target] }), "custom:g1").expectedYear).toBe(
      2032,
    );
    expect(
      byId(
        run({ customGoals: [{ ...target, metric: "invested" }] }),
        "custom:g1",
      ).expectedYear,
    ).toBe(2033);
  });

  it("parses stored settings, reading bad data as empty", () => {
    expect(
      parseMilestoneSettings({
        customGoals: [goal],
        checklist: { will: true },
      }),
    ).toEqual({
      customGoals: [goal],
      checklist: { will: true },
      checkpointSource: "moneyGuy",
      savingsTargetSource: "moneyGuy",
    });
    expect(
      parseMilestoneSettings({
        customGoals: [],
        checklist: {},
        checkpointSource: "fidelity",
      }).checkpointSource,
    ).toBe("fidelity");
    expect(
      parseMilestoneSettings({
        customGoals: [],
        checklist: {},
        checkpointSource: "vanguard",
      }).checkpointSource,
    ).toBe("moneyGuy");
    expect(
      parseMilestoneSettings({
        customGoals: [{ ...goal, target: -1 }],
        checklist: { nope: true },
      }),
    ).toEqual({
      customGoals: [],
      checklist: {},
      checkpointSource: "moneyGuy",
      savingsTargetSource: "moneyGuy",
    });
    expect(
      parseMilestoneSettings({ customGoals: null, checklist: null }),
    ).toEqual({
      customGoals: [],
      checklist: {},
      checkpointSource: "moneyGuy",
      savingsTargetSource: "moneyGuy",
    });
    expect(
      parseMilestoneSettings({ customGoals: [goal, goal], checklist: {} })
        .customGoals,
    ).toEqual([]);
  });
});

describe("summaries", () => {
  it("timeline lists reached milestones in date order", () => {
    const timeline = milestoneTimeline(run());
    expect(timeline.length).toBeGreaterThan(0);
    const years = timeline.map((t) => t.year);
    expect([...years].sort((a, b) => a - b)).toEqual(years);
  });

  it("next up skips reached milestones and the FOO", () => {
    const next = nextUpMilestones(run());
    expect(next.length).toBe(2);
    for (const r of next) {
      expect(r.status).not.toBe("reached");
      expect(r.group).not.toBe("foo");
    }
  });

  it("since last year compares the last finalized year with now", () => {
    expect(sinceLastYear(makeInput().years)).toEqual({
      fromYear: 2025,
      netWorth: [320_000, 400_000],
      liquidMultiple: [1.6, 2],
      wealthScore: [1.1, 1.2],
    });
    expect(sinceLastYear([makeYear()])).toBeNull();
  });

  it("returns nothing without history", () => {
    expect(evaluateMilestones(makeInput({ years: [] }))).toEqual([]);
  });
});

describe("input builders", () => {
  it("maps a history row: retirement vs brokerage, finalized contributions and gain only", () => {
    const row = {
      year: 2025,
      isCurrent: false,
      averageAge: 34,
      netWorthMarket: 320_000,
      portfolioTotal: 215_000,
      portfolioByType: { "401k": 150_000, ira: 30_000, brokerage: 35_000 },
      portfolioByTaxLocation: null,
      // A 10k IRA held under Portfolio: its type's default would say Retirement.
      performanceByParentCategory: {
        Retirement: { endingBalance: 170_000 },
        Portfolio: { endingBalance: 45_000 },
      },
      cash: 25_000,
      grossIncome: 150_000,
      perfContributions: 30_000,
      perfEmployerMatch: 5_000,
      perfGainLoss: 18_000,
      aawScoreMarket: 1.1,
      fiProgress: 0.16,
      mortgageBalance: 210_000,
      otherLiabilities: 0,
    };
    expect(milestoneYearFromHistory(row)).toMatchObject({
      age: row.averageAge,
      liquid: 240_000,
      cash: 25_000,
      retirement: 170_000,
      brokerage: 45_000,
      contributions: 35_000,
      gain: 18_000,
    });
    expect(milestoneYearFromHistory({ ...row, isCurrent: true })).toMatchObject(
      { contributions: null, gain: null },
    );
    // The tax-location breakdown (Retirement part only read) comes first.
    expect(
      milestoneYearFromHistory({
        ...row,
        portfolioByTaxLocation: {
          retirement: { preTax: 150_000, taxFree: 30_000, afterTax: 10_000 },
        },
      }),
    ).toMatchObject({ retirement: 190_000, brokerage: 25_000 });
  });

  it("a year with no account breakdown has no retirement/brokerage split, never its type defaults", () => {
    const row = {
      year: 2019,
      isCurrent: false,
      averageAge: 28,
      netWorthMarket: 90_000,
      portfolioTotal: 60_000,
      portfolioByType: { "401k": 50_000, brokerage: 10_000 },
      portfolioByTaxLocation: null,
      performanceByParentCategory: {},
      cash: 30_000,
      grossIncome: 90_000,
      perfContributions: null,
      perfEmployerMatch: null,
      perfGainLoss: null,
      aawScoreMarket: 1,
      fiProgress: 0.05,
      mortgageBalance: 0,
      otherLiabilities: 0,
    };
    expect(milestoneYearFromHistory(row)).toMatchObject({
      liquid: 90_000,
      retirement: null,
      brokerage: null,
    });
    // Every account under Portfolio: the data says no Retirement money.
    expect(
      milestoneYearFromHistory({
        ...row,
        performanceByParentCategory: { Portfolio: { endingBalance: 60_000 } },
      }),
    ).toMatchObject({ retirement: 0, brokerage: 60_000 });
    // Nothing invested: nothing to split, so both are 0.
    expect(
      milestoneYearFromHistory({ ...row, portfolioTotal: 0 }),
    ).toMatchObject({ retirement: 0, brokerage: 0 });
  });

  it("projection years hold today's cash flat and stop pay at retirement", () => {
    const years = milestoneProjectionYears(
      [
        {
          year: 2026,
          age: 64,
          phase: "accumulation",
          allAccountsBalance: 1_000_000,
          projectedSalary: 150_000,
          totalEmployee: 30_000,
          totalEmployer: 5_000,
        },
        {
          year: 2027,
          age: 65,
          phase: "decumulation",
          allAccountsBalance: 1_050_000,
        },
      ],
      40_000,
    );
    expect(years).toEqual([
      {
        year: 2026,
        age: 64,
        liquid: 1_040_000,
        salary: 150_000,
        contributions: 35_000,
      },
      {
        year: 2027,
        age: 65,
        liquid: 1_090_000,
        salary: null,
        contributions: null,
      },
    ]);
  });

  it("limits group 401k + 403b per person and count a family HSA once", () => {
    const acct = (
      categoryKey: string,
      employeeContrib: number,
      limit: number,
      totalContrib = employeeContrib,
      parentCategory = "Retirement",
    ) => ({
      categoryKey,
      accountType: categoryKey,
      parentCategory,
      limit,
      employeeContrib,
      totalContrib,
      payrollDeductedContrib: 0,
      nonPayrollContrib: 0,
    });
    const people = [
      {
        name: "Pat",
        accountTypes: [
          acct("401k", 10_000, 23_500),
          acct("403b", 5_000, 23_500),
          // HSA: the IRS limit counts employer money.
          { ...acct("hsa", 4_000, 8_550, 5_000), hsaCoverageType: "family" },
        ],
      },
      {
        name: "Sam",
        accountTypes: [
          // An IRA the household keeps in Portfolio.
          acct("ira", 7_000, 7_000, 7_000, "Portfolio"),
          acct("brokerage", 9_000, 0, 9_000, "Portfolio"),
          acct("brokerage", 3_000, 0, 3_000, "Retirement"),
        ],
      },
    ];
    expect(milestoneLimits(people, [], "MFJ")).toEqual([
      {
        fooStep5: false,
        retirement: true,
        payroll: null,
        checksLeft: null,
        checkRoom: null,
        owner: "Pat",
        label: "401k",
        contributed: 15_000,
        limit: 23_500,
      },
      {
        fooStep5: true,
        retirement: true,
        payroll: null,
        checksLeft: null,
        checkRoom: null,
        owner: "Household",
        label: "HSA",
        contributed: 5_000,
        limit: 8_550,
      },
      {
        fooStep5: true,
        retirement: false,
        payroll: null,
        checksLeft: null,
        checkRoom: null,
        owner: "Sam",
        label: "IRA",
        contributed: 7_000,
        limit: 7_000,
      },
    ]);
    // Retirement money with no IRS limit (a retirement brokerage account).
    expect(
      retirementUnlimitedContributions(people.flatMap((p) => p.accountTypes)),
    ).toBe(3_000);
  });

  it("a joint family HSA joins the household HSA limit", () => {
    const acct = (
      categoryKey: string,
      employeeContrib: number,
      limit: number,
      totalContrib = employeeContrib,
      hsaCoverageType: string | null = null,
    ) => ({
      categoryKey,
      accountType: categoryKey,
      parentCategory: "Retirement",
      limit,
      employeeContrib,
      totalContrib,
      payrollDeductedContrib: 0,
      nonPayrollContrib: 0,
      hsaCoverageType,
    });
    expect(
      milestoneLimits([], [acct("hsa", 8_000, 8_750, 8_500, "family")], "MFJ"),
    ).toEqual([
      {
        fooStep5: true,
        retirement: true,
        payroll: null,
        checksLeft: null,
        checkRoom: null,
        owner: "Household",
        label: "HSA",
        contributed: 8_500,
        limit: 8_750,
      },
    ]);
    // With a per-person HSA alongside, they share the one household limit.
    expect(
      milestoneLimits(
        [{ name: "Pat", accountTypes: [acct("hsa", 1_000, 8_750)] }],
        [acct("hsa", 7_000, 8_750, 7_000, "family")],
        "MFJ",
      ),
    ).toMatchObject([{ owner: "Household", contributed: 8_000, limit: 8_750 }]);
  });

  it("two self-only HSAs are two limits, not one household limit", () => {
    const hsa = (employeeContrib: number, hsaCoverageType: string | null) => ({
      categoryKey: "hsa",
      accountType: "hsa",
      parentCategory: "Retirement",
      limit: 4_400,
      employeeContrib,
      totalContrib: employeeContrib,
      payrollDeductedContrib: 0,
      nonPayrollContrib: 0,
      hsaCoverageType,
    });
    const people = [
      { name: "Pat", accountTypes: [hsa(4_400, "self_only")] },
      { name: "Sam", accountTypes: [hsa(2_000, "self_only")] },
    ];
    expect(milestoneLimits(people, [], "MFJ")).toMatchObject([
      { owner: "Pat", contributed: 4_400, limit: 4_400 },
      { owner: "Sam", contributed: 2_000, limit: 4_400 },
    ]);
    // Family coverage on either spouse makes it one shared limit (Pub 969)…
    const family = [
      people[0]!,
      {
        name: "Sam",
        accountTypes: [{ ...hsa(2_000, "family"), limit: 8_750 }],
      },
    ];
    expect(milestoneLimits(family, [], "MFJ")).toMatchObject([
      { owner: "Household", contributed: 6_400, limit: 8_750 },
    ]);
    // …but only for a married couple.
    expect(milestoneLimits(family, [], "Single")).toHaveLength(2);
  });

  it("a limited account with no limit entered is not enough data, not dropped", () => {
    const rows = milestoneLimits(
      [
        {
          name: "Pat",
          accountTypes: [
            {
              categoryKey: "401k",
              accountType: "401k",
              parentCategory: "Retirement",
              limit: 0,
              employeeContrib: 20_000,
              totalContrib: 20_000,
              payrollDeductedContrib: 0,
              nonPayrollContrib: 0,
            },
          ],
        },
      ],
      [],
    );
    expect(rows).toHaveLength(1);
    expect(
      byId(evaluateMilestones(makeInput({ limits: rows })), "foo6").status,
    ).toBe("unknown");
  });

  it("holdings shares are of the money whose mix is known", () => {
    expect(
      milestoneHoldings({
        allocation: {
          total: 100,
          unknown: 20,
          rows: [
            { name: "US", value: 60, targetPct: 0.7 },
            { name: "Bonds", value: 20, targetPct: null },
          ],
        },
        cost: { expenseRatio: 0.001, coveredShare: 0.9 },
      }),
    ).toEqual({
      coverage: 0.8,
      knownValue: 80,
      unlinkedValue: 0,
      unlinkedAccountsValue: 0,
      classes: [
        {
          name: "US",
          share: 0.75,
          targetShare: 0.7,
          taxableValue: 0,
          shelteredValue: 0,
        },
        {
          name: "Bonds",
          share: 0.25,
          targetShare: null,
          taxableValue: 0,
          shelteredValue: 0,
        },
      ],
      expenseRatio: 0.001,
      costCoverage: 0.9,
      funds: [],
    });
  });

  it("buildMilestoneInput applies Money Guy's savings rate and the mortgage costs", () => {
    const account = {
      categoryKey: "401k",
      accountType: "401k",
      limit: 23_500,
      employeeContrib: 15_000,
      totalContrib: 20_000,
      payrollDeductedContrib: 0,
      nonPayrollContrib: 0,
      employerMatch: 5_000,
      employerMatchAvailable: 7_500,
      parentCategory: "Retirement",
      tradContrib: 15_000,
      taxFreeContrib: 0,
      afterTaxContrib: 0,
      hsaContrib: 0,
      views: {
        projected: { employeeContrib: 15_000, totalContrib: 20_000 },
        blended: { employeeContrib: 15_000, totalContrib: 20_000 },
        ytd: { employeeContrib: 10_000, totalContrib: 13_000 },
      },
    };
    const totals = {
      retirementWithoutMatch: 15_000,
      retirementWithMatch: 20_000,
      portfolioWithoutMatch: 10_000,
      portfolioWithMatch: 10_000,
      compensation: 100_000,
    };
    const base = {
      inputs: {
        checkpointSource: DEFAULT_CHECKPOINT_SOURCE,
        savingsTargetSource: DEFAULT_SAVINGS_TARGET_SOURCE,
        asOfYear: 2026,
        years: [makeYear({ cash: 12_000 })],
        fiTarget: 1_000_000,
        customGoals: [],
        checklist: {},
      },
      contributions: {
        people: [
          {
            person: { name: "Pat" },
            totalCompensation: 100_000,
            salary: 100_000,
            accountTypes: [account],
            totals: {
              views: { projected: totals, blended: totals, ytd: totals },
            },
          },
        ],
        jointAccountTypes: [],
      },
      efund: efundOf(20_000, 4_000, 4),
      mortgage: {
        loans: [
          {
            id: 1,
            principalAndInterest: "1800.00",
            pmi: "0",
            insuranceAndTaxes: "450.00",
          },
        ],
        activeLoanId: 1,
        activeLoanResult: {
          remainingMonths: 200,
          payoffDate: "2043-05-01T00:00:00.000Z",
        },
      },
      projection: null,
      holdings: null,
    };
    // A date-only payoff string keeps its year in every time zone.
    expect(
      buildMilestoneInput({
        ...base,
        highIncomeThreshold: 200_000,
        mortgage: {
          ...base.mortgage!,
          activeLoanResult: { remainingMonths: 200, payoffDate: "2043-01-01" },
        },
      }).mortgage?.payoffYear,
    ).toBe(2043);
    // A reached Paid Off Date reads as ended: the loan is not active, so the
    // home reads paid off in the year its balance ends, not on schedule.
    const paidOff = buildMilestoneInput({
      ...base,
      highIncomeThreshold: 200_000,
      mortgage: {
        ...base.mortgage!,
        activeLoanResult: {
          remainingMonths: 200,
          payoffDate: "2043-05-01",
          paidOffDate: "2026-03-01",
          currentBalance: 0,
        },
      },
    }).mortgage;
    expect(paidOff).toMatchObject({
      active: false,
      payoffYear: null,
      balance: null,
    });
    const paidInput = makeInput({ mortgage: paidOff });
    paidInput.years[2] = { ...paidInput.years[2]!, mortgageBalance: 0 };
    expect(byId(evaluateMilestones(paidInput), "paidOffHome")).toMatchObject({
      status: "reached",
      reachedYear: 2026,
    });
    const below = buildMilestoneInput({
      ...base,
      highIncomeThreshold: 200_000,
    });
    // The 25% rule counts Portfolio money; step 6 the Retirement category.
    expect(below.savings).toMatchObject({
      rate: 0.3,
      retirementRate: 0.2,
      saved: 30_000,
      savedWithMatch: 30_000,
      compensation: 100_000,
      matchCounted: true,
      highIncome: false,
      highIncomeThreshold: 200_000,
    });
    expect(below.match).toEqual({
      captured: 5_000,
      available: 7_500,
      shortfalls: [
        {
          owner: "Pat",
          label: "401k",
          missed: 2_500,
          currentPct: null,
          fullPct: null,
        },
      ],
    });
    expect(below.mortgage).toEqual({
      active: true,
      monthlyHousingCost: 2_250,
      payoffYear: 2043,
      balance: null,
      annualRate: null,
      principalAndInterest: 1_800,
    });
    const above = buildMilestoneInput({ ...base, highIncomeThreshold: 90_000 });
    expect(above.savings).toMatchObject({
      rate: 0.25,
      retirementRate: 0.15,
      matchCounted: false,
      highIncome: true,
    });
    expect(above).toMatchObject({
      efundMonths: 5,
      efundEssentialMonthly: 4_000,
    });
    // A goal with $0 essentials asks for them, whatever its target months.
    const headline = (
      efund: Parameters<typeof buildMilestoneInput>[0]["efund"],
    ) =>
      byId(
        evaluateMilestones(
          buildMilestoneInput({ ...base, efund, highIncomeThreshold: 200_000 }),
        ),
        "emergencyFund",
      ).headline;
    const prompt = "Set your essential expenses to measure the emergency fund";
    expect(headline(efundOf(1_000, 0, 4))).toBe(prompt);
    expect(headline(efundOf(1_000, 0, 0))).toBe(prompt);
    expect(headline(null)).toBe("Set up an emergency fund goal");
    // The essentials a month are known with 0 target months too.
    expect(
      buildMilestoneInput({
        ...base,
        efund: efundOf(1_000, 4_000, 0),
        highIncomeThreshold: 200_000,
      }).efundEssentialMonthly,
    ).toBe(4_000);
  });
});

function efundOf(balance: number, essentials: number, targetMonths: number) {
  return calculateEFund({
    emergencyFundBalance: balance,
    outstandingSelfLoans: 0,
    essentialMonthlyExpenses: essentials,
    targetMonths,
    asOfDate: new Date("2026-06-01T00:00:00Z"),
  });
}

describe("r/personalfinance", () => {
  it("the household picks one savings rule; 15% counts Retirement money only", () => {
    const savings = makeSavings({ rate: 0.29, retirementRate: 0.149 });
    const mg = run({ savings }).map((r) => r.id);
    expect(mg).toContain("savingsRate");
    expect(mg).not.toContain("pfRetirementRate");
    const results = run({ savings, savingsTargetSource: "personalFinance" });
    expect(results.map((r) => r.id)).not.toContain("savingsRate");
    const r = byId(results, "pfRetirementRate");
    expect(r.status).toBe("reached"); // 14.9% rounds to 15%
    expect(r.note).toContain("20% is the upper end");
    // FOO step 7 stays Money Guy's.
    expect(byId(results, "foo7").status).toBe("reached");
    expect(
      byId(
        run({
          savings: makeSavings({ retirementRate: 0.12 }),
          savingsTargetSource: "personalFinance",
        }),
        "pfRetirementRate",
      ).status,
    ).toBe("behind");
  });

  it("mega backdoor room: total-additions limit less deferrals (no catch-up) and match", () => {
    const limits = {
      "401k_employee_limit": 24_500,
      "401k_total_additions_limit": 72_000,
    };
    expect(
      megaBackdoorRoom(
        [
          {
            name: "Pat",
            compensation: 150_000,
            accountTypes: [
              {
                categoryKey: "401k",
                employeeContrib: 20_000,
                employerMatch: 5_000,
              },
              { categoryKey: "ira", employeeContrib: 7_500, employerMatch: 0 },
            ],
          },
          {
            // 50+: 32,500 deferred, but catch-up doesn't count toward 415(c).
            name: "Sam",
            compensation: 200_000,
            accountTypes: [
              {
                categoryKey: "401k",
                employeeContrib: 32_500,
                employerMatch: 6_000,
              },
            ],
          },
          {
            name: "Lee",
            compensation: 90_000,
            accountTypes: [
              { categoryKey: "ira", employeeContrib: 7_500, employerMatch: 0 },
            ],
          },
          {
            // Part-time: 415(c) caps at 100% of pay.
            name: "Kim",
            compensation: 30_000,
            accountTypes: [
              {
                categoryKey: "401k",
                employeeContrib: 10_000,
                employerMatch: 1_000,
              },
            ],
          },
        ],
        limits,
      ),
    ).toEqual([
      { owner: "Pat", room: 47_000, limit: 72_000 },
      { owner: "Sam", room: 41_500, limit: 72_000 },
      { owner: "Kim", room: 19_000, limit: 30_000 },
    ]);
    expect(
      megaBackdoorRoom(
        [
          {
            name: "Pat",
            compensation: 100_000,
            accountTypes: [
              { categoryKey: "401k", employeeContrib: 1, employerMatch: 0 },
            ],
          },
        ],
        {},
      ),
    ).toEqual([]);
    const r = byId(
      run({ megaBackdoor: [{ owner: "Pat", room: 47_000, limit: 72_000 }] }),
      "megaBackdoor",
    );
    expect(r.status).toBe("unknown");
    expect(r.headline).toBe("Up to $47,000.00 a year of after-tax room");
  });

  it("near-term brokerage goals belong out of stocks", () => {
    const at = (goals: { name: string; targetYear: number }[]) =>
      byId(run({ brokerageGoals: goals }), "goalHorizon");
    expect(at([]).status).toBe("unknown");
    expect(at([{ name: "Car", targetYear: 2028 }])).toMatchObject({
      status: "behind",
      nextStep:
        "Move money for Car (2028) out of stocks into savings, CDs or I bonds — due within 3 years",
    });
    expect(at([{ name: "Roof", targetYear: 2030 }]).status).toBe("onTrack");
    expect(at([{ name: "Cabin", targetYear: 2040 }]).status).toBe("reached");
  });

  it("judges each fund against its category's bar", () => {
    const holdings = milestoneHoldings({
      allocation: { total: 100, unknown: 0, rows: [] },
      cost: { expenseRatio: 0.001, coveredShare: 1 },
      accounts: [
        {
          holdings: [
            {
              securityId: 1,
              name: "Total US",
              symbol: "AAA",
              facts: {
                expenseRatio: { value: 0.0003 },
                composition: {
                  buckets: {
                    us_equity: 0.99,
                    intl_equity: 0,
                    us_bond: 0,
                    intl_bond: 0,
                    tips: 0,
                    cash: 0.01,
                    other: 0,
                  },
                },
              },
            },
            {
              securityId: 2,
              name: "Pricey US",
              symbol: "BBB",
              facts: {
                expenseRatio: { value: 0.0044 },
                composition: {
                  buckets: {
                    us_equity: 0.95,
                    intl_equity: 0,
                    us_bond: 0,
                    intl_bond: 0,
                    tips: 0,
                    cash: 0.05,
                    other: 0,
                  },
                },
              },
            },
            {
              // A balanced fund has no main category: not judged.
              securityId: 3,
              name: "Balanced",
              symbol: "CCC",
              facts: {
                expenseRatio: { value: 0.005 },
                composition: {
                  buckets: {
                    us_equity: 0.5,
                    intl_equity: 0,
                    us_bond: 0.5,
                    intl_bond: 0,
                    tips: 0,
                    cash: 0,
                    other: 0,
                  },
                },
              },
            },
          ],
        },
        // The same fund in a second account counts once.
        {
          holdings: [
            {
              securityId: 1,
              name: "Total US",
              symbol: "AAA",
              facts: {
                expenseRatio: { value: 0.0003 },
                composition: {
                  buckets: {
                    us_equity: 1,
                    intl_equity: 0,
                    us_bond: 0,
                    intl_bond: 0,
                    tips: 0,
                    cash: 0,
                    other: 0,
                  },
                },
              },
            },
          ],
        },
      ],
    });
    expect(holdings?.funds).toHaveLength(2);
    const r = byId(run({ holdings }), "fundCosts");
    expect(r).toMatchObject({
      status: "behind",
      headline: "1 of 2 funds above the low-cost bar for their asset class",
      nextStep:
        "Swap BBB (0.44% a year) for a cheaper option on the plan's menu — under 0.10% is low-cost for US stocks",
    });
  });

  it("parses the savings rule setting", () => {
    expect(
      parseMilestoneSettings({
        customGoals: [],
        checklist: {},
        savingsTargetSource: "personalFinance",
      }).savingsTargetSource,
    ).toBe("personalFinance");
    expect(
      parseMilestoneSettings({
        customGoals: [],
        checklist: {},
        savingsTargetSource: "nope",
      }).savingsTargetSource,
    ).toBe("moneyGuy");
  });
});

describe("recommendations use what Ledgr knows", () => {
  const underSaving = makeSavings({
    rate: 0.22,
    saved: 33_000,
    compensation: 150_000,
  });
  const shortfall = {
    owner: "Pat",
    label: "401k",
    missed: 1_500,
    currentPct: 4,
    fullPct: 6,
  };

  it("the match: which account, the rate that gets it, and what it's worth", () => {
    const r = byId(
      run({
        match: { captured: 3_000, available: 4_500, shortfalls: [shortfall] },
      }),
      "foo2",
    );
    expect(r.nextStep).toBe(
      "Get the full employer match ($1,500.00 a year): raise Pat 401k to 6% of pay (now 4%)",
    );
  });

  it("IRS room: through payroll, per paycheck left; outside it, by the filing deadline", () => {
    const r = byId(
      run({
        limits: [
          {
            fooStep5: false,
            retirement: true,
            owner: "Pat",
            label: "401k",
            contributed: 15_000,
            limit: 23_500,
            payroll: true,
            checksLeft: 4,
          },
          {
            fooStep5: true,
            retirement: true,
            owner: "Pat",
            label: "IRA",
            contributed: 5_000,
            limit: 7_000,
            payroll: false,
          },
        ],
      }),
      "foo5",
    );
    expect(r.nextStep).toBe(
      "Pat IRA: $2,000.00 more reaches the 2026 IRS limit — 2026 contributions are allowed until the tax-filing deadline",
    );
    const r6 = byId(
      run({
        limits: [
          {
            fooStep5: false,
            retirement: true,
            owner: "Pat",
            label: "401k",
            contributed: 15_000,
            limit: 23_500,
            payroll: true,
            checksLeft: 4,
          },
        ],
        savings: makeSavings({ retirementRate: 0.1 }),
      }),
      "foo6",
    );
    expect(r6.nextStep).toBe(
      "Pat 401k: $8,500.00 more reaches the 2026 IRS limit — about $2,125.00 more a paycheck for the 4 left this year",
    );
  });

  it("IRS room never asks a paycheck for more than it has left", () => {
    const limit = (checkRoom: number) => ({
      fooStep5: false,
      retirement: true,
      owner: "Pat",
      label: "401k",
      contributed: 500,
      limit: 23_500,
      payroll: true,
      checksLeft: 1,
      checkRoom,
    });
    const step = (checkRoom: number) =>
      byId(
        run({
          limits: [limit(checkRoom)],
          savings: makeSavings({ retirementRate: 0.1 }),
        }),
        "foo6",
      ).nextStep;
    expect(step(3_500)).toBe(
      "Pat 401k: $23,000.00 more reaches the 2026 IRS limit — that's about $23,000.00 more a paycheck for the 1 left, more than the $3,500.00 each check has left after today's payroll contributions; raise it for next year",
    );
    expect(step(25_000)).toBe(
      "Pat 401k: $23,000.00 more reaches the 2026 IRS limit — about $23,000.00 more a paycheck for the 1 left this year",
    );
  });

  it("the savings rate starts with a missed match", () => {
    const r = byId(
      run({
        savings: underSaving,
        match: { captured: 3_000, available: 4_500, shortfalls: [shortfall] },
      }),
      "savingsRate",
    );
    expect(r.nextStep).toMatch(/— start with the employer match in Pat 401k$/);
  });

  it("the emergency fund in dollars", () => {
    const r = byId(
      run({ efundMonths: 2, efundEssentialMonthly: 4_000 }),
      "emergencyFund",
    );
    expect(r.nextStep).toBe(
      "Add about $4,000.00 to your emergency fund to reach 3 months of essential expenses ($4,000.00 a month)",
    );
  });

  it("the mortgage: the extra principal a month that pays it off by the target age", () => {
    expect(
      extraPrincipalToPayOffBy(
        {
          active: true,
          monthlyHousingCost: 0,
          payoffYear: 2050,
          balance: 100_000,
          annualRate: 0,
          principalAndInterest: 600,
        },
        100,
      ),
    ).toBe(400);
    expect(
      extraPrincipalToPayOffBy(
        { active: true, monthlyHousingCost: 0, payoffYear: 2050 },
        100,
      ),
    ).toBeNull();
    const r = byId(
      run({
        mortgage: {
          active: true,
          monthlyHousingCost: 2_500,
          payoffYear: 2060,
          balance: 200_000,
          annualRate: 0.06,
          principalAndInterest: 1_199.1,
        },
      }),
      "paidOffHome",
    );
    expect(r.nextStep).toMatch(
      /^Pay about \$[\d,.]+ more principal a month to own the home by 60 — it's on schedule \d+ years after age 60$/,
    );
  });

  const holdings = (sheltered: number, taxable: number) => ({
    coverage: 1,
    knownValue: 100_000,
    unlinkedValue: 0,
    unlinkedAccountsValue: 0,
    classes: [
      {
        name: "US stocks",
        share: 0.8,
        targetShare: 0.6,
        shelteredValue: sheltered,
        taxableValue: taxable,
      },
      {
        name: "Bonds",
        share: 0.2,
        targetShare: 0.4,
        shelteredValue: 0,
        taxableValue: 0,
      },
    ],
    expenseRatio: 0.0005,
    costCoverage: 1,
    funds: [],
  });

  it("rebalancing: where a sale costs no tax", () => {
    expect(
      byId(run({ holdings: holdings(80_000, 0) }), "rebalance").nextStep,
    ).toMatch(/ — inside tax-advantaged accounts, so no tax$/);
    expect(
      byId(run({ holdings: holdings(0, 80_000) }), "rebalance").nextStep,
    ).toMatch(
      /steer new contributions; selling in taxable accounts realizes gains$/,
    );
    expect(
      byId(run({ holdings: holdings(10_000, 70_000) }), "rebalance").nextStep,
    ).toMatch(/sell the \$10k in tax-advantaged accounts first \(no tax\)/);
    expect(classesUnderTarget(holdings(0, 0))).toEqual(["Bonds"]);
  });

  it("fund costs: switch in an account you choose funds in; the plan's menu otherwise; names its funds", () => {
    const r = byId(
      run({
        holdings: {
          ...holdings(0, 0),
          funds: [
            {
              name: "AAA",
              bucket: "us_equity",
              expenseRatio: 0.005,
              switchable: true,
            },
            {
              name: "BBB",
              bucket: "us_equity",
              expenseRatio: 0.005,
              switchable: false,
            },
          ],
        },
      }),
      "fundCosts",
    );
    expect(r.nextStep).toMatch(/Swap AAA \(.*\) for a low-cost index fund/);
    expect(r.nextStep).toMatch(
      /Swap BBB \(.*\) for a cheaper option on the plan's menu/,
    );
    expect(r.subjects).toEqual(["AAA", "BBB"]);
  });
});

describe("input builders: the context recommendations use", () => {
  const acct = (o: Record<string, unknown>) => ({
    categoryKey: "401k",
    accountType: "401k",
    parentCategory: "Retirement",
    limit: 23_500,
    employeeContrib: 10_000,
    totalContrib: 10_000,
    payrollDeductedContrib: 0,
    nonPayrollContrib: 0,
    ...o,
  });

  it("limits know how they're filled and the owner's paychecks left", () => {
    const [k, ira] = milestoneLimits(
      [
        {
          name: "Pat",
          checksLeft: 5,
          accountTypes: [
            acct({ payrollDeductedContrib: 10_000 }),
            acct({
              categoryKey: "ira",
              accountType: "ira",
              limit: 7_000,
              employeeContrib: 5_000,
              totalContrib: 5_000,
              nonPayrollContrib: 5_000,
            }),
          ],
        },
      ],
      [],
    );
    expect(k).toMatchObject({ payroll: true, checksLeft: 5, checkRoom: null });
    expect(ira).toMatchObject({ payroll: false, checksLeft: 5 });
  });

  it("a person's limits carry each check's room after today's payroll money; a household limit none", () => {
    const pat = (salary: number, payrollDeductedContrib: number) =>
      milestoneLimits(
        [
          {
            name: "Pat",
            checksLeft: 5,
            salary,
            periodsPerYear: 26,
            accountTypes: [
              acct({ payrollDeductedContrib }),
              // A Portfolio payroll row takes from the same check.
              acct({
                categoryKey: "brokerage",
                accountType: "brokerage",
                parentCategory: "Portfolio",
                payrollDeductedContrib: 2_600,
              }),
            ],
          },
        ],
        [],
      )[0];
    // (78,000 − 7,800 − 2,600) ÷ 26
    expect(pat(78_000, 7_800)).toMatchObject({
      checksLeft: 5,
      checkRoom: 2_600,
    });
    expect(pat(78_000, 80_000)).toMatchObject({ checkRoom: 0 });
    expect(pat(0, 7_800)).toMatchObject({ checkRoom: null });
    const [joint] = milestoneLimits([], [acct({})]);
    expect(joint).toMatchObject({ checksLeft: null, checkRoom: null });
  });

  it("match shortfalls: accounts a dollar or more short, with the rates", () => {
    expect(
      matchShortfalls([
        {
          name: "Pat",
          accountTypes: [
            {
              ...acct({}),
              employerMatch: 3_000,
              employerMatchAvailable: 4_500,
              currentPctOfSalary: 4,
              fullMatchPctOfSalary: 6,
            } as never,
            {
              ...acct({}),
              employerMatch: 1_000,
              employerMatchAvailable: 1_000.5,
            } as never,
          ],
        },
      ]),
    ).toEqual([
      { owner: "Pat", label: "401k", missed: 1_500, currentPct: 4, fullPct: 6 },
    ]);
  });

  it("holdings: each class's dollars by taxable vs tax-advantaged, and which funds can switch", () => {
    const fund = (symbol: string, value: number) => ({
      securityId: null,
      name: symbol,
      symbol,
      value,
      facts: {
        expenseRatio: { value: 0.004 },
        composition: { buckets: { us_equity: 1 } as Record<string, number> },
      },
    });
    const h = milestoneHoldings({
      allocation: {
        total: 300,
        unknown: 0,
        rows: [
          { name: "US", value: 300, targetPct: 1, buckets: ["us_equity"] },
        ],
      },
      cost: { expenseRatio: 0.004, coveredShare: 1 },
      accounts: [
        { accountType: "brokerage", holdings: [fund("TAX", 100)] },
        { accountType: "401k", holdings: [fund("PLAN", 200)] },
      ],
    } as never)!;
    expect(h.classes[0]).toMatchObject({
      taxableValue: 100,
      shelteredValue: 200,
    });
    expect(
      Object.fromEntries(h.funds.map((f) => [f.name, f.switchable])),
    ).toEqual({
      TAX: true,
      PLAN: false,
    });
  });
});

describe("FOO steps 3 and 9 with the debts list", () => {
  const debt = (
    o: Partial<MilestoneDebt> & Pick<MilestoneDebt, "name" | "kind">,
  ): MilestoneDebt => ({
    balance: 10_000,
    rate: 0.05,
    ownerAge: 35,
    open: true,
    payoffYear: 2030,
    never: false,
    stale: false,
    paidOffYear: null,
    ...o,
  });
  const otherDebt = { manual: 0, creditCardMapped: 0 };

  it("step 3 judges each debt against Money Guy's line for its owner's age", () => {
    // 5.5% student loan: below the 6% line in your 20s, above 5% in your 30s.
    const student = (ownerAge: number) =>
      byId(
        run({
          debts: [
            debt({
              name: "Nelnet",
              kind: "student_loan",
              rate: 0.055,
              ownerAge,
            }),
          ],
          otherDebt,
        }),
        "foo3",
      );
    expect(student(27)).toMatchObject({
      status: "reached",
      headline: "No high-interest debt",
    });
    expect(student(33)).toMatchObject({
      status: "behind",
      alert: true,
      subjects: ["Nelnet"],
      impact: { kind: "perYear", amount: 550 },
    });
    expect(student(33).nextStep).toMatch(/Nelnet \(5\.5%\)/);
    // The amount is in the text itself.
    expect(student(33).nextStep).toMatch(/about \$550 a year in interest$/);
  });

  it("a card on the list is a balance carried at any rate; mapped cards aren't judged", () => {
    expect(
      byId(
        run({
          debts: [debt({ name: "Visa", kind: "credit_card", rate: null })],
          otherDebt,
        }),
        "foo3",
      ),
    ).toMatchObject({
      status: "behind",
      note: "No rate yet for Visa (interest not counted)",
    });
    const mapped = byId(
      run({ debts: [], otherDebt: { manual: 0, creditCardMapped: 900 } }),
      "foo3",
    );
    expect(mapped).toMatchObject({
      status: "reached",
      headline: "No debt besides the mortgage",
    });
    expect(mapped.note).toMatch(/aren't judged/);
  });

  it("step 3 can't judge a debt without a rate, or debt that isn't itemized", () => {
    expect(
      byId(
        run({
          debts: [debt({ name: "Loan", kind: "personal_loan", rate: null })],
          otherDebt,
        }),
        "foo3",
      ),
    ).toMatchObject({ status: "unknown", headline: "No rate for Loan" });
    expect(
      byId(
        run({ debts: [], otherDebt: { manual: 2400, creditCardMapped: 0 } }),
        "foo3",
      ).headline,
    ).toBe("$2,400.00 of other debt not itemized");
  });

  it("step 9 is debt-free in the last payoff year — mortgage or other debt", () => {
    // run()'s mortgage is paid off in 2045.
    expect(
      byId(
        run({
          debts: [debt({ name: "Car", kind: "auto_loan", payoffYear: 2050 })],
          otherDebt,
        }),
        "foo9",
      ),
    ).toMatchObject({
      status: "onTrack",
      expectedYear: 2050,
      headline: "Debt-free 2050",
    });
    expect(
      byId(
        run({
          debts: [debt({ name: "Car", kind: "auto_loan", payoffYear: 2028 })],
          otherDebt,
        }),
        "foo9",
      ).expectedYear,
    ).toBe(2045);
  });

  it("step 9: a debt that never pays off is behind; one without a payment is unknown; paid-off debts are achievements", () => {
    expect(
      byId(
        run({
          debts: [
            debt({
              name: "Visa",
              kind: "credit_card",
              payoffYear: null,
              never: true,
            }),
          ],
          otherDebt,
        }),
        "foo9",
      ),
    ).toMatchObject({ status: "behind" });
    const r = byId(
      run({
        debts: [
          debt({ name: "Loan", kind: "personal_loan", payoffYear: null }),
          debt({
            name: "Nelnet",
            kind: "student_loan",
            open: false,
            balance: 0,
            paidOffYear: 2017,
          }),
        ],
        otherDebt,
      }),
      "foo9",
    );
    expect(r.status).toBe("unknown");
    expect(r.achievements).toEqual([{ year: 2017, label: "Paid off Nelnet" }]);
  });

  it("step 9: an open debt whose payoff estimate has passed asks for a new balance, not 'on track'", () => {
    const r = byId(
      run({
        debts: [
          debt({
            name: "Car",
            kind: "auto_loan",
            payoffYear: null,
            stale: true,
          }),
        ],
        otherDebt,
      }),
      "foo9",
    );
    expect(r.status).toBe("unknown");
    expect(r.nextStep).toMatch(/Update the balance of Car/);
  });

  it("step 9: a payoff date still ahead is not an achievement yet", () => {
    const r = byId(
      run({
        debts: [debt({ name: "Car", kind: "auto_loan", paidOffYear: 2099 })],
        otherDebt,
      }),
      "foo9",
    );
    expect(r.achievements ?? []).toEqual([]);
  });

  it("without the list, a mortgage plus other debt is no longer 'on track'", () => {
    const input = makeInput();
    input.years[2] = { ...input.years[2]!, otherLiabilities: 2_400 };
    expect(byId(evaluateMilestones(input), "foo9")).toMatchObject({
      status: "unknown",
      headline: "Mortgage and other debt in progress",
    });
  });
});

describe("save your raises (60/40)", () => {
  const raise = (year: number, share: number, estimated = false) => ({
    year,
    raise: 10_000,
    savingChange: share * 10_000,
    share,
    estimated,
  });

  it("judged on the latest raise, with every raise counted in the note", () => {
    const r = byId(
      run({ raises: [raise(2023, 0.8), raise(2024, 0.6)] }),
      "saveRaises",
    );
    expect(r.status).toBe("reached");
    expect(r.reachedYear).toBe(2024);
    expect(r.headline).toBe("Saved 60% of the 2024 raise");
    expect(r.note).toBe("2 of 2 raises at 60% or more");
    expect(r.impact).toBeNull();
  });

  it("behind: the yearly amount that closes the gap", () => {
    const r = byId(run({ raises: [raise(2024, 0.2, true)] }), "saveRaises");
    expect(r.status).toBe("behind");
    expect(r.nextStep).toBe(
      "Contribute $4,000 more a year to save 60% of the 2024 raise",
    );
    expect(r.impact).toEqual({ kind: "perYear", amount: 4_000 });
    expect(r.note).toContain("contributions still estimated");
  });

  it("saving less after a raise says how much less", () => {
    const r = byId(run({ raises: [raise(2024, -0.5)] }), "saveRaises");
    expect(r.headline).toBe("Saved $5,000 less after the 2024 raise");
    expect(r.progress).toBe(0);
  });

  it("not judged without history or without a raise", () => {
    expect(byId(run({ raises: null }), "saveRaises").status).toBe("unknown");
    expect(byId(run({ raises: [] }), "saveRaises").headline).toBe(
      "No raise to judge yet",
    );
  });
});

describe("Always Be Buying", () => {
  const months = (states: ("invested" | "notInvested" | "unknown")[]) =>
    states.map((state, i) => ({
      month: `2026-${String(i + 1).padStart(2, "0")}`,
      state,
    }));
  const down = (year: number, heldUp: boolean) => ({
    year,
    gain: -10_000,
    contributed: heldUp ? 20_000 : 10_000,
    prior: 20_000,
    heldUp,
  });

  it("reached: every covered month bought and the latest losing year held up", () => {
    const r = byId(
      run({
        buying: {
          months: months(["invested", "unknown", "invested"]),
          downYears: [down(2022, true)],
        },
      }),
      "alwaysBuying",
    );
    expect(r.status).toBe("reached");
    expect(r.headline).toBe(
      "Bought every month of the last 2 · kept buying through 2022's loss",
    );
    expect(r.note).toBe("1 of 1 losing year held up");
  });

  it("a covered month without a deposit is behind", () => {
    const r = byId(
      run({
        buying: { months: months(["invested", "notInvested"]), downYears: [] },
      }),
      "alwaysBuying",
    );
    expect(r.status).toBe("behind");
    expect(r.headline).toBe("1 of the last 2 months without a deposit");
    expect(r.nextStep).toContain("automatic investment every month");
  });

  it("contributions that dropped in the latest losing year are behind", () => {
    const r = byId(
      run({
        buying: {
          months: null,
          downYears: [down(2020, true), down(2022, false)],
        },
      }),
      "alwaysBuying",
    );
    expect(r.status).toBe("behind");
    expect(r.headline).toBe(
      "Contributed 50% of the year before in 2022, a losing year",
    );
    expect(r.note).toBe("1 of 2 losing years held up");
  });

  it("not judged with nothing to go on", () => {
    expect(
      byId(run({ buying: { months: [], downYears: [] } }), "alwaysBuying")
        .status,
    ).toBe("unknown");
  });
});

describe("borrowing: 20/3/8 and student loans", () => {
  const borrowing = (
    over: Partial<NonNullable<MilestoneInput["borrowing"]>> = {},
  ) => ({ carLoans: [], studentLoans: [], jointStudentLoans: 0, ...over });
  const car = {
    name: "Car",
    purchasePrice: 30_000,
    originalAmount: 24_000,
    termMonths: 36,
    monthlyPayment: 600,
  };

  it("no car loan passes; one within 20/3/8 passes with its payment share", () => {
    expect(byId(run({ borrowing: borrowing() }), "carRule").headline).toBe(
      "No car loan",
    );
    const r = byId(
      run({
        borrowing: borrowing({ carLoans: [car] }),
        savings: makeSavings({ compensation: 120_000 }),
      }),
      "carRule",
    );
    expect(r.status).toBe("reached");
    expect(r.headline).toBe("Within 20/3/8 — car payments 6.0% of gross pay");
  });

  it("a long term and a heavy payment are behind, each named", () => {
    const r = byId(
      run({
        borrowing: borrowing({
          carLoans: [{ ...car, termMonths: 72, monthlyPayment: 1_200 }],
        }),
        savings: makeSavings({ compensation: 120_000 }),
      }),
      "carRule",
    );
    expect(r.status).toBe("behind");
    expect(r.headline).toBe("Car: 72-month term (36 or fewer)");
    expect(r.note).toBe("Car payments are 12.0% of gross pay (8% or less)");
  });

  it("missing details aren't judged", () => {
    const r = byId(
      run({
        borrowing: borrowing({ carLoans: [{ ...car, purchasePrice: null }] }),
        savings: makeSavings({ compensation: 120_000 }),
      }),
      "carRule",
    );
    expect(r.status).toBe("unknown");
  });

  it("student loans over the first full year's pay are behind; under it reached", () => {
    const loan = (total: number) => ({
      owner: "Alex",
      totalOriginal: total,
      loanYear: 2010,
      firstSalary: { year: 2015, salary: 52_000 },
    });
    const over = byId(
      run({ borrowing: borrowing({ studentLoans: [loan(80_000)] }) }),
      "studentLoans",
    );
    expect(over.status).toBe("behind");
    expect(over.headline).toBe(
      "Alex borrowed $80,000 against $52,000 earned in 2015",
    );
    expect(
      byId(
        run({ borrowing: borrowing({ studentLoans: [loan(30_000)] }) }),
        "studentLoans",
      ).status,
    ).toBe("reached");
  });

  it("student loans without an amount or a salary say what's missing", () => {
    const r = byId(
      run({
        borrowing: borrowing({
          studentLoans: [
            {
              owner: "Alex",
              totalOriginal: null,
              loanYear: 2010,
              firstSalary: null,
            },
          ],
        }),
      }),
      "studentLoans",
    );
    expect(r.status).toBe("unknown");
    expect(r.headline).toBe("Alex: add each loan's original amount");
  });

  it("a loan with no owner is still said when someone else's loans are judged", () => {
    const r = byId(
      run({
        borrowing: borrowing({
          studentLoans: [
            {
              owner: "Alex",
              totalOriginal: 30_000,
              loanYear: 2010,
              firstSalary: { year: 2015, salary: 52_000 },
            },
          ],
          jointStudentLoans: 1,
        }),
      }),
      "studentLoans",
    );
    expect(r.status).toBe("reached");
    expect(r.note).toBe("Give each student loan an owner to judge it");
  });
});
