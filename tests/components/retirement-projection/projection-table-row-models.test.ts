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
import { taxTypeLabel } from "@/lib/config/display-labels";
import type { ProjectionState } from "@/components/retirement-projection/projection-table-types";
import type { TooltipData } from "@/components/retirement-projection/types";
import {
  contributionTaxTypeTotals,
  displaySalary,
  gapDrawnItems,
  yearAgesTooltip,
} from "@/components/retirement-projection/table/projection-table-accum-row.model";
import {
  contributionShown,
  proRateShown,
} from "@/components/retirement-projection/table/contribution-total.model";
import { totalContributionTooltip } from "@/components/retirement-projection/table/projection-table-accum-balances.model";
import {
  categoryCellColor,
  categoryCellText,
  slotDebugLine,
  taxTypeCellText,
  totalWithdrawalText,
} from "@/components/retirement-projection/table/projection-table-decum-row.model";
import { totalWithdrawalTooltip } from "@/components/retirement-projection/table/projection-table-decum-balances.model";
import { annAndBo, people } from "../projection-household";

const deflate: ProjectionState["deflate"] = (v) => v / 2;
const renderTooltip = ((data: TooltipData) =>
  data) as unknown as ProjectionState["renderTooltip"];
/** What a model handed the renderer. */
const dataOf = (node: unknown) => node as TooltipData;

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
    expect(displaySalary(yr, false, undefined, "all", deflate)).toBe(
      formatCurrency(yr.projectedSalary / 2),
    );
  });

  it("contributionTaxTypeTotals lists the household's buckets, deflated", () => {
    const yr = { ...accum(2027), totalTraditional: 1000, totalRoth: 400 };
    const lines = contributionTaxTypeTotals(yr, null, [], deflate);
    expect(lines.slice(0, 2)).toEqual([
      { label: taxTypeLabel("preTax"), amount: 500, color: "blue" },
      { label: taxTypeLabel("taxFree"), amount: 200, color: "violet" },
    ]);
  });

  it("contributionTaxTypeTotals lists a filtered person's accounts by tax type", () => {
    const yr = accum(2027);
    const mine = (yr.individualAccountBalances ?? []).map((ia) => ({
      ...ia,
      contribution: 100,
    }));
    const pt = {} as ReturnType<ProjectionState["getPersonYearTotals"]>;
    const lines = contributionTaxTypeTotals(yr, pt, mine, deflate);
    expect(lines.map((l) => [l.amount, l.color])).toEqual([
      [50, "blue"],
      [50, "violet"],
      [50, "amber"],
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

  it("totalContributionTooltip shows a gap year's withdrawal, deflated", () => {
    const yr = accum(2030);
    const data = dataOf(
      totalContributionTooltip(
        yr,
        null,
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
    const tooltip = (pt: ReturnType<ProjectionState["getPersonYearTotals"]>) =>
      dataOf(
        totalContributionTooltip(
          yr,
          pt,
          pt ? 1 : "all",
          undefined,
          undefined,
          deflate,
          undefined,
          undefined,
          undefined,
          renderTooltip,
          pt != null,
          pt ? "Ann" : "",
          undefined,
          [],
          undefined,
        ),
      ) as { withdrawals?: { amount: number }; meta?: string };
    const household = tooltip(null);
    expect(household.withdrawals?.amount).toBeCloseTo(
      yr.gapDraw!.withdrawal / 2,
      6,
    );
    expect(household.meta).toBeDefined();
    const person = tooltip(
      {} as ReturnType<ProjectionState["getPersonYearTotals"]>,
    );
    expect(person.withdrawals).toBeUndefined();
    expect(person.meta).toBeUndefined();
  });
});

describe("decumulation row view model", () => {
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
    expect(totalWithdrawalText(deflate, 0, yr, yr)).toBe(
      `-${formatCurrency(yr.totalWithdrawal / 2)}`,
    );
    const empty = {
      ...yr,
      totalWithdrawal: 0,
      retirementBalance: 0,
      projectedExpenses: 1,
    };
    expect(totalWithdrawalText(deflate, 0, empty, empty)).toBe("depleted");
  });

  it("totalWithdrawalTooltip keeps the penalty-locked shortfall, deflated", () => {
    const yr = decum(2035);
    const data = dataOf(
      totalWithdrawalTooltip(
        yr,
        "all",
        yr,
        new Map(yr.slots.map((s) => [s.category, s])),
        yr.config.lumpSums,
        deflate,
        () => ({}),
        undefined,
        undefined,
        undefined,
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
  const year = (proRateFraction: number | null) =>
    ({
      year: 2026,
      proRateFraction,
      totalEmployee: 15000,
      totalEmployer: 3000,
      individualAccountBalances: [
        {
          ownerPersonId: 1,
          contribution: 10000,
          rampContribution: 1000,
          employerMatch: 2000,
        },
        { ownerPersonId: 2, contribution: 6000, employerMatch: 1000 },
      ],
    }) as unknown as EngineAccumulationYear;
  const specs = [
    { personId: 1, baseAnnual: 20000 },
    { personId: 2, baseAnnual: 12000 },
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

  it("pro-rates a part year against the shown person's specs, deflated", () => {
    expect(proRateShown(year(0.5), 1, specs, deflate)).toEqual({
      months: 6,
      annualAmount: 10000,
      proRatedAmount: 4500,
    });
    expect(proRateShown(year(0.5), "all", specs, deflate)).toEqual({
      months: 6,
      annualAmount: 16000,
      proRatedAmount: 7500,
    });
    expect(proRateShown(year(null), 1, specs, deflate)).toBeUndefined();
  });
});
