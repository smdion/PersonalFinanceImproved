/* eslint-disable no-restricted-syntax -- as unknown as casts hand the view model a tooltip renderer that returns its data */
/**
 * The projection table rows' view models (plan commit 20): each function
 * takes the row's values and formats them with the page's formatters. The
 * years come from a real engine run of an invented household; the tooltip
 * renderer hands back the data it was given, so each line can be read.
 * `deflate` halves every amount, so a figure that skips it shows.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import type {
  EngineAccumulationYear,
  EngineDecumulationYear,
  ProjectionResult,
} from "@/lib/pure/engine/types";
import { formatCurrency } from "@/lib/utils/format";
import type { AccountCategory } from "@/lib/config/account-types";
import {
  getAccountTypeConfig,
  getDisplayConfig,
} from "@/lib/config/account-types";
import {
  PERF_CATEGORY_RETIREMENT,
  taxTypeLabel,
} from "@/lib/config/display-labels";
import type { ProjectionState } from "@/components/retirement-projection/projection-table-types";
import type { TooltipData } from "@/components/retirement-projection/types";
import {
  contributionTaxTypeTotals,
  displaySalary,
  gapDrawnItems,
  savingsRateTooltip,
  yearAgesTooltip,
} from "@/components/retirement-projection/table/projection-table-accum-row.model";
import {
  categoryContributionTooltip,
  overflowContributionTooltip,
} from "@/components/retirement-projection/table/projection-table-accum-contributions.model";
import {
  annualShown,
  contributionShown,
  proRateShown,
  savingsRateShown,
} from "@/components/retirement-projection/table/contribution-total.model";
import { salaryShown } from "@/components/retirement-projection/table/projection-table-accum-row.model";
import { taxTypeContributionShown } from "@/components/retirement-projection/table/tax-type-contribution.model";
import { totalContributionTooltip } from "@/components/retirement-projection/table/projection-table-accum-balances.model";
import {
  categoryCellColor,
  categoryCellText,
  reinvestedItems,
  slotDebugLine,
  taxTypeCellText,
  totalWithdrawalItems,
} from "@/components/retirement-projection/table/projection-table-decum-row.model";
import {
  lumpSumsShown,
  totalWithdrawalColor,
  totalWithdrawalText,
  withdrawalShown,
  withdrawnShown,
} from "@/components/retirement-projection/table/withdrawal-total.model";
import { HOUSEHOLD_DRAW_NOTE } from "@/lib/config/display-labels";
import { totalWithdrawalTooltip } from "@/components/retirement-projection/table/projection-table-decum-balances.model";
import { spendingSourceLabel } from "@/components/retirement-projection/table/spending-source-label";
import { annAndBo, people } from "../projection-household";

const deflate: ProjectionState["deflate"] = (v) => v / 2;
const renderTooltip = ((data: TooltipData) =>
  data) as unknown as ProjectionState["renderTooltip"];
/** What a model handed the renderer. */
const dataOf = (node: unknown) => node as TooltipData;
const moneyOf = (node: unknown) =>
  node as Extract<TooltipData, { kind: "money" }>;

let projection: ProjectionResult;
const accum = (year: number) =>
  projection.projectionByYear.find(
    (y) => y.year === year && y.phase === "accumulation",
  ) as EngineAccumulationYear;
const decum = (year: number) =>
  projection.projectionByYear.find(
    (y) => y.year === year && y.phase === "decumulation",
  ) as EngineDecumulationYear;

beforeAll(() => {
  projection = calculateProjection(annAndBo());
});

describe("accumulation row view model", () => {
  it("yearAgesTooltip names each person's age that year", () => {
    const data = dataOf(
      yearAgesTooltip(people, undefined, renderTooltip, accum(2027)),
    );
    expect(data).toMatchObject({ kind: "info" });
    const texts = (data as { lines: { text: string }[] }).lines.map(
      (l) => l.text,
    );
    expect(texts).toContain("Ann: 51");
  });

  it("yearAgesTooltip shows nothing with no people", () => {
    expect(
      yearAgesTooltip([], undefined, renderTooltip, accum(2027)),
    ).toBeUndefined();
  });

  it("displaySalary is the household salary, deflated and formatted", () => {
    const yr = accum(2027);
    expect(displaySalary(yr, "all", deflate)).toBe(
      formatCurrency(yr.projectedSalary / 2),
    );
  });

  it("contributionTaxTypeTotals lists the shown own saving by the bucket each part books to, deflated", () => {
    const part = (
      ownerPersonId: number,
      category: string,
      taxType: string,
      contribution: number,
      rampContribution?: number,
    ) => ({
      ownerPersonId,
      category,
      taxType,
      contribution,
      rampContribution,
      employerMatch: 0,
    });
    // A 401(k) part saved as after-tax books to Pre-Tax.
    const parts = [
      part(1, "401k", "preTax", 1000),
      part(1, "401k", "afterTax", 400),
      part(1, "401k", "taxFree", 600),
      part(2, "brokerage", "afterTax", 300, 100),
    ];
    const yr = {
      year: 2027,
      individualAccountBalances: parts,
      sliceTotals: parts,
    } as unknown as EngineAccumulationYear;
    expect(contributionTaxTypeTotals(yr, 1, deflate)).toEqual([
      { label: taxTypeLabel("preTax"), amount: 700, color: "blue" },
      { label: taxTypeLabel("taxFree"), amount: 300, color: "violet" },
    ]);
    expect(
      contributionTaxTypeTotals(yr, "all", deflate).map((l) => [
        l.amount,
        l.color,
      ]),
    ).toEqual([
      [700, "blue"],
      [300, "violet"],
      [100, "amber"],
    ]);
  });

  it("gapDrawnItems lists each account drawn in a gap year, signed and deflated", () => {
    const yr = accum(2030);
    const shown = yr.individualAccountBalances ?? [];
    const items = gapDrawnItems(yr, shown, deflate);
    const drawn = shown.filter((ia) => (ia.draw?.withdrawal ?? 0) > 0);
    expect(items).toHaveLength(drawn.length);
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.prefix).toBe("-");
      expect(item.color).toBe("red");
    }
    const sum = items.reduce((s, i) => s + i.amount, 0);
    const want = drawn.reduce((s, ia) => s + ia.draw!.withdrawal, 0) / 2;
    expect(sum).toBeCloseTo(want, 6);
  });

  it("totalContributionTooltip's sentence names a gap year's paycheck deductions beside its tax", () => {
    const base = accum(2030);
    const meta = (paycheckDeductions: number) =>
      moneyOf(
        totalContributionTooltip(
          { ...base, gapDraw: { ...base.gapDraw!, paycheckDeductions } },
          "all",
          undefined,
          undefined,
          deflate,
          undefined,
          undefined,
          undefined,
          renderTooltip,
          false,
          "",
          undefined,
          [],
          undefined,
        ),
      ).meta;
    // Deflated by half: 2,400 shows as $1,200.00.
    expect(meta(2_400)).toContain(" tax, $1,200.00 of paycheck deductions and");
    expect(meta(0)).not.toContain("paycheck deductions");
  });

  it("totalContributionTooltip's header reads Employee only when every part that saved is a payroll plan's", () => {
    const base = accum(2030);
    const slice = base.sliceTotals[0]!;
    /** The year's parts: [category, own saving]; a brokerage's money is overflow. */
    const header = (...parts: [AccountCategory, number][]) =>
      moneyOf(
        totalContributionTooltip(
          {
            ...base,
            sliceTotals: parts.map(([category, contribution]) => ({
              ...slice,
              category,
              contribution,
              rampContribution: 0,
            })),
          },
          "all",
          undefined,
          undefined,
          deflate,
          undefined,
          undefined,
          undefined,
          renderTooltip,
          false,
          "",
          undefined,
          [],
          undefined,
        ),
      ).header;
    expect(header(["401k", 1000], ["hsa", 500])).toMatch(/^Employee: /);
    // A 401(k) over its limit overflows to a brokerage with no spec of its own.
    expect(header(["401k", 1000], ["brokerage", 500])).toMatch(
      /^Contributions: /,
    );
    // A part that saved nothing this year doesn't count.
    expect(header(["401k", 1000], ["ira", 0])).toMatch(/^Employee: /);
    expect(header(["ira", 500])).toMatch(/^Contributions: /);
  });

  it("totalContributionTooltip shows a gap year's withdrawal, deflated", () => {
    const yr = accum(2030);
    const data = dataOf(
      totalContributionTooltip(
        yr,
        "all",
        undefined,
        undefined,
        deflate,
        undefined,
        undefined,
        undefined,
        renderTooltip,
        false,
        "",
        undefined,
        [],
        undefined,
      ),
    ) as { withdrawals?: { amount: number } };
    expect(yr.gapDraw!.withdrawal).toBeGreaterThan(0);
    expect(data.withdrawals?.amount).toBeCloseTo(yr.gapDraw!.withdrawal / 2, 6);
  });

  it("totalContributionTooltip keeps a gap year's household figures when the year has no account rows", () => {
    const yr = { ...accum(2030), individualAccountBalances: [] };
    const tooltip = (personFilter: ProjectionState["personFilter"]) =>
      dataOf(
        totalContributionTooltip(
          yr,
          personFilter,
          undefined,
          undefined,
          deflate,
          undefined,
          undefined,
          undefined,
          renderTooltip,
          personFilter !== "all",
          personFilter !== "all" ? "Ann" : "",
          undefined,
          [],
          undefined,
        ),
      ) as { withdrawals?: { amount: number }; meta?: string };
    const household = tooltip("all");
    expect(household.withdrawals?.amount).toBeCloseTo(
      yr.gapDraw!.withdrawal / 2,
      6,
    );
    expect(household.meta).toBeDefined();
    const person = tooltip(1);
    expect(person.withdrawals).toBeUndefined();
    expect(person.meta).toBeUndefined();
  });
});

describe("decumulation row view model", () => {
  it("reinvestedItems reads what the year reinvested: RMD excess reinvested or spent, Social Security reinvested", () => {
    const yr = (rmd: number, socialSecurity: number) => ({
      ...decum(2033),
      rmdExcessAmount: 1000,
      reinvested: { rmd, socialSecurity },
    });
    expect(reinvestedItems(yr(1000, 600), deflate)).toEqual([
      {
        label: "RMD excess reinvested",
        amount: 500,
        prefix: "+",
        color: "amber",
      },
      {
        label: "Social Security above spending, reinvested",
        amount: 300,
        prefix: "+",
        color: "amber",
      },
    ]);
    expect(reinvestedItems(yr(0, 0), deflate)).toEqual([
      {
        label: "RMD excess spent (not reinvested)",
        amount: 500,
        color: "gray",
      },
    ]);
    expect(
      reinvestedItems({ ...yr(0, 0), rmdExcessAmount: 0 }, deflate),
    ).toEqual([]);
  });

  it("categoryCellText shows a draw with a minus sign, deflated", () => {
    const yr = decum(2033);
    const slot = yr.slots.find((s) => s.withdrawal > 0)!;
    expect(
      categoryCellText([], slot.category, slot.withdrawal, deflate, yr),
    ).toBe(`-${formatCurrency(slot.withdrawal / 2)}`);
    expect(categoryCellText([], slot.category, 0, deflate, yr)).toBe("---");
  });

  it("categoryCellColor is the category's color when no lump sum lands", () => {
    const yr = decum(2033);
    const slot = yr.slots.find((s) => s.withdrawal > 0)!;
    expect(categoryCellColor([], slot.category, slot.withdrawal)).not.toBe(
      "text-green-600",
    );
  });

  it("taxTypeCellText nets lump sums against the draw", () => {
    const yr = decum(2033);
    const lump = [
      { amount: 1000, targetAccount: "brokerage", label: "Gift" },
    ] as unknown as EngineDecumulationYear["config"]["lumpSums"];
    expect(taxTypeCellText(lump, "afterTax", 400, deflate, yr)).toBe(
      `+${formatCurrency(300)}`,
    );
    expect(taxTypeCellText(lump, "afterTax", 1400, deflate, yr)).toBe(
      `-${formatCurrency(200)}`,
    );
  });

  it("totalWithdrawalText shows the year's draw, and depleted when the money is gone", () => {
    const yr = decum(2033);
    expect(totalWithdrawalText(deflate, 0, yr.totalWithdrawal, yr)).toBe(
      `-${formatCurrency(yr.totalWithdrawal / 2)}`,
    );
    const empty = {
      ...yr,
      totalWithdrawal: 0,
      retirementBalance: 0,
      projectedExpenses: 1,
    };
    expect(totalWithdrawalText(deflate, 0, 0, empty)).toBe("depleted");
  });

  it("totalWithdrawalTooltip names the Retirement budget the projection's response spent", () => {
    const yr = { ...decum(2035), withdrawalSized: false };
    const spent = {
      result: projection,
      decumulationBudgetProfileId: 7,
      decumulationBudgetColumn: 1,
      decumulationExpenseOverride: null,
      budgetProfileSummaries: [
        { id: 7, name: "Retire", columnLabels: ["Lean", "Full"] },
      ],
    } as unknown as ProjectionState["engineData"];
    const label = (engineData: ProjectionState["engineData"]) =>
      (
        dataOf(
          totalWithdrawalTooltip(
            yr,
            "all",
            yr,
            yr.config.lumpSums,
            deflate,
            () => ({}),
            engineData,
            undefined,
            false,
            renderTooltip,
            false,
            undefined,
            undefined,
          ),
        ) as { budget?: { profile: string } }
      ).budget?.profile;
    expect(label(spent)).toBe("Retire (Full)");
    expect(label({ result: null } as ProjectionState["engineData"])).toBe(
      undefined,
    );
  });

  it("totalWithdrawalTooltip keeps the penalty-locked shortfall, deflated", () => {
    const yr = decum(2035);
    const data = dataOf(
      totalWithdrawalTooltip(
        yr,
        "all",
        yr,
        yr.config.lumpSums,
        deflate,
        () => ({}),
        undefined,
        undefined,
        false,
        renderTooltip,
        false,
        undefined,
        undefined,
      ),
    ) as { shortfall?: { penaltyAvoidedAmount?: number } };
    expect(yr.penaltyAvoidedShortfall).toBeGreaterThan(0);
    expect(data.shortfall?.penaltyAvoidedAmount).toBeCloseTo(
      yr.penaltyAvoidedShortfall! / 2,
      6,
    );
  });
});

describe("the salary and savings rate a row shows", () => {
  const parts = [
    {
      ownerPersonId: 1,
      contribution: 10000,
      rampContribution: 1000,
      employerMatch: 2000,
    },
    { ownerPersonId: 2, contribution: 6000, employerMatch: 1000 },
  ];
  const year = (proRateFraction: number | null, byPerson = true) =>
    ({
      year: 2026,
      proRateFraction,
      projectedSalary: 200000,
      projectedSalaryByPerson: byPerson ? { 1: 120000, 2: 80000 } : undefined,
      individualAccountBalances: parts,
      sliceTotals: parts,
    }) as unknown as EngineAccumulationYear;

  /** One earner, Ann: the year names the household salary as hers. */
  const annAlone = {
    ...year(null),
    projectedSalaryByPerson: { 1: 200000 },
  } as unknown as EngineAccumulationYear;

  it("is the household's, or the filtered person's own, never the household's for a person", () => {
    expect(salaryShown(year(null), 1)).toBe(120000);
    expect(salaryShown(year(null), "all")).toBe(200000);
    // Bo has no job: no salary, not Ann's.
    expect(salaryShown(annAlone, 2)).toBe(0);
    expect(salaryShown(annAlone, 1)).toBe(200000);
    // A year that doesn't say whose salary it is shows none for a person.
    expect(salaryShown(year(null, false), 1)).toBeUndefined();
    expect(displaySalary(year(null, false), 1, deflate)).toBe("---");
  });

  it("rates a non-earner against no salary, not the earner's", () => {
    const rate = savingsRateShown(annAlone, 2, false);
    expect(rate.amount).toBe(6000);
    expect(rate.fullSalary).toBe(0);
    expect(savingsRateShown(year(null, false), 2, false).fullSalary).toBe(0);
  });

  it("rates the household's own saving (and match when counted) as before", () => {
    const rate = savingsRateShown(year(null), "all", false);
    expect(rate.amount).toBe(15000);
    expect(rate.salary).toBe(200000);
    expect(rate.rate).toBeCloseTo(0.075, 9);
    expect(savingsRateShown(year(null), "all", true).amount).toBe(18000);
  });

  it("rates a person's own saving and match against that person's salary, pro-rated", () => {
    const rate = savingsRateShown(year(0.5), 1, true);
    expect(rate.amount).toBe(11000);
    expect(rate.fullSalary).toBe(120000);
    expect(rate.salary).toBe(60000);
    expect(rate.rate).toBeCloseTo(11000 / 60000, 9);
    expect(rate.employeeRate).toBeCloseTo(9000 / 60000, 9);
    expect(rate.ofHousehold).toBe(false);
    expect(savingsRateShown(year(null), "all", false).ofHousehold).toBe(true);
  });

  it("compares only the household's rate with the household's target", () => {
    const targetYear = {
      ...year(null),
      config: { contributionRate: 0.2 },
    } as unknown as EngineAccumulationYear;
    const noteOf = (personFilter: "all" | number) => {
      const data = dataOf(
        savingsRateTooltip(
          targetYear,
          savingsRateShown(targetYear, personFilter, false),
          false,
          deflate,
          PERF_CATEGORY_RETIREMENT,
          [],
          undefined,
          renderTooltip,
        ),
      ) as { lines: { text: string }[] };
      return data.lines.some((l) => l.text.startsWith("Actual "));
    };
    expect(noteOf("all")).toBe(true);
    expect(noteOf(1)).toBe(false);
  });
});

describe("the withdrawal total a retirement year shows", () => {
  /** 2033: only Bo's brokerage is drawn. */
  const boDraw = (yr: EngineDecumulationYear) =>
    yr.individualAccountBalances.find((ia) => ia.name === "Bo Brokerage")!.draw!
      .withdrawal;
  const tooltipOf = (
    yr: EngineDecumulationYear,
    personFilter: ProjectionState["personFilter"],
  ) =>
    moneyOf(
      totalWithdrawalTooltip(
        yr,
        personFilter,
        yr,
        yr.config.lumpSums,
        deflate,
        () => ({}),
        undefined,
        undefined,
        false,
        renderTooltip,
        false,
        undefined,
        undefined,
      ),
    );

  it("is the filtered person's draws, or the year's total with no filter", () => {
    const yr = decum(2033);
    expect(boDraw(yr)).toBeGreaterThan(0);
    expect(withdrawalShown(yr, "all")).toBe(yr.totalWithdrawal);
    expect(withdrawalShown(yr, 2)).toBeCloseTo(boDraw(yr), 6);
    expect(withdrawalShown(yr, 1)).toBe(0);
  });

  it("is amber while the household is short of its target, whoever's draws it shows", () => {
    const year = (targetWithdrawal: number) =>
      ({
        totalWithdrawal: 1000,
        targetWithdrawal,
        retirementBalance: 5000,
        projectedExpenses: 1000,
      }) as unknown as EngineDecumulationYear;
    expect(totalWithdrawalColor(0, 300, year(2000))).toBe("text-amber-500");
    expect(totalWithdrawalColor(0, 1000, year(2000))).toBe("text-amber-500");
    expect(totalWithdrawalColor(0, 300, year(1000))).toBe("text-red-600");
    expect(totalWithdrawalColor(500, 300, year(2000))).toBe("text-green-600");
    expect(totalWithdrawalColor(0, 0, year(2000))).toBe("text-muted");
  });

  it("names the household's tax and shortfall beside a person's draws", () => {
    const yr = {
      ...decum(2033),
      taxCost: 800,
      targetWithdrawal: decum(2033).totalWithdrawal + 1000,
    };
    const mine = tooltipOf(yr, 2);
    expect(mine.withdrawals).toEqual({ amount: boDraw(yr) / 2 });
    expect(mine.meta2).toContain(HOUSEHOLD_DRAW_NOTE.tax);
    expect(mine.meta2).toContain(formatCurrency(400));
    expect(mine.meta2).toContain(HOUSEHOLD_DRAW_NOTE.short);
    const household = tooltipOf(yr, "all");
    expect(household.withdrawals).toEqual({
      amount: yr.totalWithdrawal / 2,
      taxCost: 400,
    });
    expect(household.meta2).toBeUndefined();
  });

  it("names the rate as a Rate-Seeded year's source, a carried figure's year, and notes only a typed year", () => {
    const profiles = [
      {
        id: 7,
        name: "Lean",
        isActive: true,
        columnLabels: ["Low", "High"],
        columnMonths: null,
        columnTotals: [1000, 2000],
        weightedAnnualTotal: null,
      },
    ];
    const label = (
      spendingSource: Exclude<
        EngineDecumulationYear["spendingSource"],
        "carried"
      >,
    ) => ({
      typed: spendingSourceLabel(
        { spendingSource },
        90000,
        7,
        profiles,
        1,
        "Bought a car",
      ),
      profile: spendingSourceLabel(
        { spendingSource },
        undefined,
        7,
        profiles,
        1,
        "A note",
      ),
    });
    const carried = {
      spendingSource: "carried",
      carriedFromYear: 2031,
    } as const;
    for (const override of [90000, undefined])
      expect(
        spendingSourceLabel(carried, override, 7, profiles, 1, "A note"),
      ).toBe("Carried from 2031");
    expect(label("rate")).toEqual({
      typed: "Initial Withdrawal Rate",
      profile: "Initial Withdrawal Rate",
    });
    expect(label("typed")).toEqual({
      typed: "Set for this year (Bought a car)",
      profile: "Lean (High) (A note)",
    });
    expect(label("budget")).toEqual({
      typed: "Set for this year",
      profile: "Lean (High)",
    });
    expect(
      spendingSourceLabel(
        { spendingSource: "budget" },
        undefined,
        8,
        profiles,
        1,
        null,
      ),
    ).toBeUndefined();
  });

  it("names the tooltip's other household lines as the household's, under a filter only", () => {
    const yr = { ...decum(2033), taxCost: 0 };
    expect(withdrawnShown(yr, 2, deflate, true).meta2).toContain(
      HOUSEHOLD_DRAW_NOTE.others,
    );
    expect(withdrawnShown(yr, 2, deflate, false).meta2 ?? "").not.toContain(
      HOUSEHOLD_DRAW_NOTE.others,
    );
    expect(withdrawnShown(yr, "all", deflate, true).meta2).toBeUndefined();
  });

  it("nets the year's lump sums in the cells with no filter, and none under a person filter", () => {
    const lumps = [
      { amount: 50000, targetAccount: "brokerage", label: "Gift" },
    ] as unknown as EngineDecumulationYear["config"]["lumpSums"];
    expect(lumpSumsShown(lumps, "all")).toBe(lumps);
    expect(lumpSumsShown(lumps, 1)).toEqual([]);
  });

  it("lists a run with no account rows by part, an HSA draw apart from Traditional", () => {
    const part = (category: string, taxType: string, withdrawal: number) => ({
      category,
      taxType,
      withdrawal,
    });
    const yr = {
      year: 2040,
      totalWithdrawal: 1800,
      totalTraditionalWithdrawal: 1300,
      individualAccountBalances: [],
      sliceTotals: [
        part("401k", "preTax", 1000),
        part("401k", "taxFree", 500),
        part("hsa", "hsa", 300),
      ],
    } as unknown as EngineDecumulationYear;
    const items = totalWithdrawalItems(yr, "all", [], deflate, () => ({}));
    expect(items.map((item) => [item.label, item.amount])).toEqual([
      [taxTypeLabel("preTax"), 500],
      [taxTypeLabel("taxFree"), 250],
      [getAccountTypeConfig("hsa").displayLabel, 150],
    ]);
  });
});

describe("slotDebugLine", () => {
  const slot = (category: string, w: number, t: number, r: number) =>
    ({
      category,
      withdrawal: w,
      traditionalWithdrawal: t,
      rothWithdrawal: r,
    }) as unknown as EngineDecumulationYear["slots"][number];

  it("splits a Roth-split type's draw into Traditional and Roth", () => {
    expect(slotDebugLine(slot("401k", 3000, 2000, 1000), deflate, 2040)).toBe(
      ` 401k: -${formatCurrency(1500)} (trad ${formatCurrency(1000)}, roth ${formatCurrency(500)})`,
    );
  });

  it("shows an HSA draw alone, not the slot's mirror of it as traditional", () => {
    expect(slotDebugLine(slot("hsa", 3000, 3000, 0), deflate, 2040)).toBe(
      ` hsa: -${formatCurrency(1500)}`,
    );
  });
});

describe("the contribution total a row shows", () => {
  const parts = [
    {
      ownerPersonId: 1,
      contribution: 10000,
      rampContribution: 1000,
      employerMatch: 2000,
    },
    { ownerPersonId: 2, contribution: 6000, employerMatch: 1000 },
  ];
  const year = (proRateFraction: number | null) =>
    ({
      year: 2026,
      proRateFraction,
      individualAccountBalances: parts,
      sliceTotals: parts,
    }) as unknown as EngineAccumulationYear;
  // Person 1 also pays a joint account and person 2's account.
  const specs = [
    { personId: 1, accountOwnerPersonIds: [1], baseAnnual: 20000 },
    { personId: 2, accountOwnerPersonIds: [2], baseAnnual: 12000 },
    { personId: 1, accountOwnerPersonIds: [], baseAnnual: 4000 },
    { personId: 1, accountOwnerPersonIds: [2], baseAnnual: 8000 },
  ] as unknown as ProjectionState["contribSpecs"];

  it("is a person's own saving (the ramp apart) and match, or the household's totals", () => {
    expect(contributionShown(year(null), 1)).toEqual({
      ownSaving: 9000,
      match: 2000,
    });
    expect(contributionShown(year(null), "all")).toEqual({
      ownSaving: 15000,
      match: 3000,
    });
  });

  it("pro-rates a part year against the specs paying the shown person's accounts, deflated", () => {
    expect(proRateShown(year(0.5), 1, specs, deflate)).toEqual({
      months: 6,
      annualAmount: 10000,
      proRatedAmount: 4500,
    });
    expect(proRateShown(year(0.5), 2, specs, deflate)).toEqual({
      months: 6,
      annualAmount: 10000,
      proRatedAmount: 3000,
    });
    expect(proRateShown(year(0.5), "all", specs, deflate)).toEqual({
      months: 6,
      annualAmount: 22000,
      proRatedAmount: 7500,
    });
    expect(proRateShown(year(null), 1, specs, deflate)).toBeUndefined();
  });

  it("a category's pro-rate line takes the full year of the specs paying the shown person's accounts", () => {
    const catSpecs = specs!.map((sp) => ({
      ...sp,
      category: "401k" as const,
      name: "401k",
      taxTreatment: "pre_tax",
    }));
    const tooltip = (filter: ProjectionState["personFilter"]) =>
      moneyOf(
        categoryContributionTooltip(
          catSpecs,
          filter,
          44000,
          8000,
          deflate,
          year(0.5),
          "401k",
          0,
          "Bo",
          3000,
          0,
          renderTooltip,
          "401(k)",
          undefined,
        ),
      ).proRate;
    expect(tooltip(2)?.annualAmount).toBe(10000);
    expect(tooltip("all")?.annualAmount).toBe(22000);
    expect(annualShown(specs!, 1)).toBe(20000);
    expect(
      annualShown(
        [...specs!, { accountOwnerPersonIds: [1, 2], baseAnnual: 6000 }],
        1,
      ),
    ).toBeUndefined();
  });

  it("the overflow tooltip shares the shown person's overflow among the specs paying their accounts", () => {
    const ofSpecs = [
      { name: "Brokerage", accountOwnerPersonIds: [1], baseAnnual: 3000 },
      { name: "Brokerage", accountOwnerPersonIds: [2], baseAnnual: 1000 },
    ] as unknown as NonNullable<ProjectionState["contribSpecs"]>;
    const tooltip = (
      specsOf: NonNullable<ProjectionState["contribSpecs"]>,
      filter: ProjectionState["personFilter"],
      ofEmp: number,
    ) =>
      moneyOf(
        overflowContributionTooltip(
          specsOf,
          filter,
          ofEmp,
          0,
          deflate,
          year(0.5),
          "brokerage",
          renderTooltip,
          "Brokerage",
        ),
      );
    const mine = tooltip(ofSpecs, 1, 1500);
    expect(mine.items?.map((i) => i.amount)).toEqual([750]);
    expect(mine.proRate?.annualAmount).toBe(1500);
    const all = tooltip(ofSpecs, "all", 2000);
    expect(all.items?.map((i) => i.amount)).toEqual([750, 250]);
    expect(all.proRate?.annualAmount).toBe(2000);
    const split = tooltip(
      [
        ...ofSpecs,
        { name: "Brokerage", accountOwnerPersonIds: [1, 2], baseAnnual: 500 },
      ] as unknown as NonNullable<ProjectionState["contribSpecs"]>,
      1,
      1500,
    );
    // A brokerage has no employer side: its line is the plain contribution.
    expect(split.items?.map((i) => [i.label, i.amount])).toEqual([
      ["Contributions", 750],
    ]);
    expect(split.proRate).toBeUndefined();
  });

  it("names a lone unowned contribution line Employee only where its type has an employer side", () => {
    const label = (cat: "401k" | "brokerage") =>
      moneyOf(
        categoryContributionTooltip(
          [{ name: cat, baseAnnual: 1000 }] as unknown as NonNullable<
            ProjectionState["contribSpecs"]
          >,
          "all",
          1000,
          1000,
          deflate,
          year(null),
          cat,
          0,
          "",
          1000,
          0,
          renderTooltip,
          cat,
          undefined,
        ),
      ).items?.[0]?.label;
    expect(label("401k")).toBe("Employee");
    expect(label("brokerage")).toBe("Contributions");
  });

  it("a tax type's full year is its shown specs', none for a person whose rows hold part of a shared spec", () => {
    const spec = (owners: number[]) => ({
      category: "401k",
      taxTreatment: "pre_tax",
      accountOwnerPersonIds: owners,
      baseAnnual: 1000,
    });
    const annual = (specsOf: ReturnType<typeof spec>[]) =>
      taxTypeContributionShown(
        year(0.5),
        1,
        "preTax",
        specsOf as unknown as ProjectionState["contribSpecs"],
        deflate,
      ).annual;
    expect(annual([spec([1]), spec([2])])).toBe(1000);
    expect(annual([spec([1]), spec([1, 2])])).toBeUndefined();
  });

  it("a tax type's line names employer money by the sub-type of the specs bringing it in", () => {
    const yr = {
      year: 2026,
      proRateFraction: null,
      individualAccountBalances: [
        {
          name: "Ann ESPP",
          ownerPersonId: 1,
          category: "brokerage",
          taxType: "afterTax",
          contribution: 4000,
          employerMatch: 600,
        },
      ],
      sliceTotals: [],
    } as unknown as EngineAccumulationYear;
    const labelOf = (name: string) =>
      taxTypeContributionShown(
        yr,
        1,
        "afterTax",
        [
          {
            category: "brokerage",
            name,
            matchAnnual: 600,
            accountOwnerPersonIds: [1],
          },
        ] as unknown as ProjectionState["contribSpecs"],
        deflate,
      ).items[0]?.matchLabel;
    expect(labelOf("ESPP")).toBe(
      getDisplayConfig("brokerage", "ESPP").employerMatchLabel,
    );
    expect(labelOf("ESPP")).not.toBe(
      getDisplayConfig("brokerage").employerMatchLabel,
    );
    expect(labelOf("brokerage")).toBe(
      getDisplayConfig("brokerage").employerMatchLabel,
    );
  });

  it("shows no pro-rate line for a person whose rows hold part of a spec split between owners", () => {
    const split = [
      ...specs!,
      { personId: 1, accountOwnerPersonIds: [1, 2], baseAnnual: 6000 },
    ] as unknown as ProjectionState["contribSpecs"];
    expect(proRateShown(year(0.5), 1, split, deflate)).toBeUndefined();
    expect(proRateShown(year(0.5), 2, split, deflate)).toBeUndefined();
    expect(proRateShown(year(0.5), "all", split, deflate)?.annualAmount).toBe(
      25000,
    );
  });
});
