/* eslint-disable no-restricted-syntax -- as unknown as casts build the engine query payload and the card state without every unrelated field */
/**
 * Smoke test before the split of projection-table-accum-row.tsx and
 * projection-table-decum-row.tsx (RULES § Refactoring: smoke tests before
 * any split; target-architecture § 8.7). A dated temporary net: the split
 * that replaces these two files replaces this test.
 *
 * Each row renders from a real engine run of an invented household, through
 * the real derived-state hook: a saving year, a gap year (one spouse retired,
 * the other still paid, accounts paying in), a retirement year, and the
 * penalty-locked year (the only reachable account is empty and the rest is
 * locked until 59½, so part of the need goes unmet).
 */
import { describe, it, expect, beforeAll } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { calculateProjection } from "@/lib/pure/engine";
import type {
  EngineAccumulationYear,
  EngineDecumulationYear,
  ProjectionResult,
} from "@/lib/pure/engine/types";
import { formatCurrency } from "@/lib/utils/format";
import { getAllCategories } from "@/lib/config/account-types";
import { useProjectionDerived } from "@/components/retirement-projection/use-projection-derived";
import type { ProjectionFormState } from "@/components/retirement-projection/use-projection-form-state";
import type { ProjectionQueries } from "@/components/retirement-projection/use-projection-queries";
import type { ProjectionState } from "@/components/retirement-projection/projection-table-types";
import { AccumulationRow } from "@/components/retirement-projection/table/projection-table-accum-row";
import { DecumulationRow } from "@/components/retirement-projection/table/projection-table-decum-row";
import type { RenderSimulationCellOptions } from "@/components/retirement-projection/table/projection-table-mc-cell";
import {
  annAndBo,
  cappedEarners,
  engineDataFor,
  people,
} from "../projection-household";

/** The card's state for one engine result: the real derived-state hook,
 *  plus the view settings the card's form hook would supply. */
function stateFor(
  result: ProjectionResult,
  personFilter: "all" | number = "all",
  contributionSpecs: object[] = [],
): ProjectionState {
  const engineData = engineDataFor(result, contributionSpecs);
  const queries = {
    engineQuery: { data: engineData, isLoading: false, isFetching: false },
    contributionProfilesQuery: { data: undefined },
    salaryProfilesQuery: { data: undefined },
    viewSimulation: { run: null, readsOwn: false },
  } as unknown as ProjectionQueries;
  const form = {
    accumOverrides: [],
    decumOverrides: [],
    showAllYears: true,
    personFilter,
    isPersonFiltered: personFilter !== "all",
    projectionView: "baseline",
  } as unknown as ProjectionFormState;
  const { result: derived } = renderHook(() =>
    useProjectionDerived(form, queries, {
      withdrawalRate: 0.04,
      people,
      dollarMode: "nominal",
    }),
  );
  return {
    ...form,
    ...derived.current,
    balanceView: "taxType",
    contributionView: "account",
    diagMode: false,
    withdrawalRoutingMode: "waterfall",
    bracketOptimizerResult: null,
  } as unknown as ProjectionState;
}

const mcCellOpts = (state: ProjectionState): RenderSimulationCellOptions => ({
  simulationBandsByYear: null,
  simulationDetByYear: null,
  deflate: state.deflate,
  isPersonFiltered: false,
  diagMode: false,
  renderTooltip: state.renderTooltip,
});

let projection: ProjectionResult;
let state: ProjectionState;

function yearOf<P extends "accumulation" | "decumulation">(
  year: number,
  phase: P,
) {
  const yr = projection.projectionByYear.find((y) => y.year === year)!;
  expect(yr.phase).toBe(phase);
  return yr as P extends "accumulation"
    ? EngineAccumulationYear
    : EngineDecumulationYear;
}

function renderAccum(year: number) {
  const yr = yearOf(year, "accumulation");
  render(
    <TooltipProvider>
      <table>
        <tbody>
          <AccumulationRow
            yr={yr}
            state={state}
            isPhaseTransition={false}
            hasOverride={false}
            people={people}
            simulationCellOpts={mcCellOpts(state)}
          />
        </tbody>
      </table>
    </TooltipProvider>,
  );
  return { yr, row: screen.getByRole("row") };
}

function renderDecum(year: number) {
  const yr = yearOf(year, "decumulation");
  render(
    <TooltipProvider>
      <table>
        <tbody>
          <DecumulationRow
            yearRow={yr}
            state={state}
            isPhaseTransition={false}
            hasOverride={false}
            people={people}
            simulationCellOpts={mcCellOpts(state)}
          />
        </tbody>
      </table>
    </TooltipProvider>,
  );
  return { yr, row: screen.getByRole("row") };
}

/** Opens a cell's tooltip the way a keyboard user does, returns its text. */
function tooltipOf(cell: HTMLElement): string {
  fireEvent.focus(cell);
  return screen
    .getAllByRole("tooltip")
    .map((t) => t.textContent)
    .join(" ");
}

beforeAll(() => {
  projection = calculateProjection(annAndBo());
  state = stateFor(projection);
});

describe("AccumulationRow smoke", () => {
  it("a saving year: the year, SAVE, the household salary, no draw", () => {
    const { yr, row } = renderAccum(2027);
    const cells = within(row).getAllByRole("cell");
    expect(cells[0]).toHaveTextContent("2027");
    expect(cells[1]).toHaveTextContent("SAVE");
    expect(row).not.toHaveTextContent("DRAW");
    expect(cells[2]).toHaveTextContent(formatCurrency(yr.projectedSalary));
    // The year cell's tooltip names each person's age that year.
    expect(tooltipOf(cells[0]!)).toContain("Ann: 51");
  });

  it("a gap year: Bo's pay only, and the accounts pay in (SAVE + DRAW)", () => {
    const { yr, row } = renderAccum(2030);
    expect(yr.gapDraw?.withdrawal).toBeGreaterThan(0);
    const cells = within(row).getAllByRole("cell");
    expect(cells[1]).toHaveTextContent("SAVE");
    expect(cells[1]).toHaveTextContent("DRAW");
    expect(cells[2]).toHaveTextContent(formatCurrency(yr.projectedSalary));
    expect(yr.projectedSalary).toBeLessThan(90000);
  });

  it("a gap year that stops saving reads HOLD", () => {
    projection = calculateProjection(annAndBo({ gapYearStopSaving: true }));
    state = stateFor(projection);
    try {
      const { yr, row } = renderAccum(2030);
      expect(yr.savingStopped).toBe(true);
      expect(within(row).getAllByRole("cell")[1]).toHaveTextContent("HOLD");
    } finally {
      projection = calculateProjection(annAndBo());
      state = stateFor(projection);
    }
  });
});

describe("AccumulationRow tax-type contribution cells", () => {
  /** A cell's dollars ("---" is none). */
  const dollarsOf = (text: string | null) => {
    const found = /\$([\d,]+\.\d\d)/.exec(text ?? "");
    return found ? Number(found[1]!.replace(/,/g, "")) : 0;
  };
  /** 2027's tax-type contribution cells and its Total, in the capped
   *  earners' run. */
  function contributionCells(personFilter: "all" | number, boShared = false) {
    const { input, contributionSpecs } = cappedEarners(boShared);
    const saved = { projection, state };
    projection = calculateProjection(input);
    state = {
      ...stateFor(projection, personFilter, contributionSpecs),
      contributionView: "taxType",
    };
    try {
      const { yr, row } = renderAccum(2027);
      const columns = (["preTax", "taxFree", "hsa", "afterTax"] as const)
        .filter((t) => state.visibleColumns.contributionTaxTypes.has(t))
        .map((t) => t as string);
      const cells = within(row).getAllByRole("cell");
      const byBucket = new Map(
        columns.map((c, i) => [c, dollarsOf(cells[4 + i]!.textContent)]),
      );
      const bucketSum = [...byBucket.values()].reduce((s, v) => s + v, 0);
      return {
        yr,
        byBucket,
        bucketSum,
        total: dollarsOf(cells[4 + columns.length]!.textContent),
      };
    } finally {
      ({ projection, state } = saved);
    }
  }
  /** What a person's part of one tax type took in: saving and match. */
  const partIn = (yr: EngineAccumulationYear, owner: number, taxType: string) =>
    yr.individualAccountBalances
      .filter((ia) => ia.ownerPersonId === owner && ia.taxType === taxType)
      .reduce((s, ia) => s + ia.contribution + ia.employerMatch, 0);

  it("a person over the IRS limit: their parts' saving and match, adding up to their Total", () => {
    const { yr, byBucket, bucketSum, total } = contributionCells(1);
    const annTraditional = yr.individualAccountBalances.find(
      (ia) => ia.ownerPersonId === 1 && ia.taxType === "preTax",
    )!;
    expect(annTraditional.contribution).toBeLessThan(30000);
    expect(byBucket.get("preTax")).toBeCloseTo(partIn(yr, 1, "preTax"), 2);
    expect(bucketSum).toBeCloseTo(total, 2);
  });

  it("a spec listed as paying both owners' parts still counts in the person's cells", () => {
    const { yr, byBucket, bucketSum, total } = contributionCells(2, true);
    expect(byBucket.get("preTax")).toBeCloseTo(partIn(yr, 2, "preTax"), 2);
    expect(byBucket.get("taxFree")).toBeCloseTo(partIn(yr, 2, "taxFree"), 2);
    expect(bucketSum).toBeCloseTo(total, 2);
  });

  it("the household's cells add up to its Total, the overflow included", () => {
    const { yr, bucketSum, total } = contributionCells("all");
    expect(yr.overflowToBrokerage).toBeGreaterThan(0);
    expect(bucketSum).toBeCloseTo(total, 2);
    // The Total, read from the parts, is the year's slot totals.
    expect(total).toBeCloseTo(yr.totalEmployee + yr.totalEmployer, 2);
  });
});

describe("DecumulationRow smoke", () => {
  it("a retirement year: DRAW, no salary, the withdrawal and the balance", () => {
    const { yr, row } = renderDecum(2033);
    const cells = within(row).getAllByRole("cell");
    expect(cells[0]).toHaveTextContent("2033");
    expect(cells[1]).toHaveTextContent("DRAW");
    expect(cells[2]).toHaveTextContent("---");
    expect(row).toHaveTextContent(`-${formatCurrency(yr.totalWithdrawal)}`);
    expect(yr.totalWithdrawal).toBeGreaterThan(0);
  });

  it("the penalty-locked year: the unmet need excludes the locked money", () => {
    const { yr, row } = renderDecum(2035);
    expect(yr.penaltyAvoidedShortfall).toBeGreaterThan(0);
    // The total-withdrawal cell: the last one showing the year's draw
    // (the per-account cells before it can show the same amount).
    const withdrawalCell = within(row)
      .getAllByRole("cell")
      .filter((c) =>
        c.textContent?.includes(`-${formatCurrency(yr.totalWithdrawal)}`),
      )
      .at(-1)!;
    const tip = tooltipOf(withdrawalCell);
    expect(tip).toMatch(/penalty/i);
    expect(tip).toContain(formatCurrency(yr.penaltyAvoidedShortfall!));
  });

  it("the year Ann turns 59½: her 401k is drawn and marked eligible", () => {
    const { yr, row } = renderDecum(2036);
    const ann401k = yr.individualAccountBalances!.find(
      (ia) => ia.name === "Ann 401k",
    )!;
    expect(ann401k.draw?.withdrawal).toBeGreaterThan(0);
    expect(ann401k.draw?.eligibilityLocked).toBe(false);
    expect(row).toHaveTextContent(`-${formatCurrency(yr.totalWithdrawal)}`);
  });
});

describe("DecumulationRow withdrawal cells under a person filter", () => {
  /** 2033: only Bo's brokerage is reachable, so it alone is drawn. */
  const boDraw = () => {
    const yr = yearOf(2033, "decumulation");
    const drawn = yr.individualAccountBalances.find(
      (ia) => ia.name === "Bo Brokerage",
    )!.draw!.withdrawal;
    expect(drawn).toBeGreaterThan(0);
    return drawn;
  };
  /** The withdrawal cell of one account type (or tax type) in 2033's row. */
  function withdrawalCell(
    personFilter: number,
    view: "account" | "taxType",
    column: string,
  ) {
    const saved = state;
    state = { ...stateFor(projection, personFilter), contributionView: view };
    try {
      const { row } = renderDecum(2033);
      const columns =
        view === "account"
          ? getAllCategories().filter((c) =>
              state.visibleColumns.contributionCats.has(c),
            )
          : (["preTax", "taxFree", "hsa", "afterTax"] as const).filter((t) =>
              state.visibleColumns.contributionTaxTypes.has(t),
            );
      expect(columns).toContain(column);
      return within(row).getAllByRole("cell")[
        4 + (columns as readonly string[]).indexOf(column)
      ]!;
    } finally {
      state = saved;
    }
  }

  it("the brokerage cell shows Bo's draw under Bo's filter", () => {
    expect(withdrawalCell(2, "account", "brokerage")).toHaveTextContent(
      `-${formatCurrency(boDraw())}`,
    );
  });

  it("the brokerage cell shows no draw under Ann's filter, though Bo drew from his", () => {
    boDraw();
    expect(withdrawalCell(1, "account", "brokerage")).toHaveTextContent("---");
  });

  it("the after-tax cell shows no draw under Ann's filter, though Bo drew from his", () => {
    boDraw();
    expect(withdrawalCell(1, "taxType", "afterTax")).toHaveTextContent("---");
  });

  /** The withdrawal total cell, after the account-type cells. */
  function totalCell(personFilter: number) {
    const saved = state;
    state = {
      ...stateFor(projection, personFilter),
      contributionView: "account",
    };
    try {
      const { row } = renderDecum(2033);
      const columns = getAllCategories().filter((c) =>
        state.visibleColumns.contributionCats.has(c),
      );
      return within(row).getAllByRole("cell")[4 + columns.length]!;
    } finally {
      state = saved;
    }
  }

  it("a person's tax-type withdrawal tooltip nets no household lump sum its cell leaves out", () => {
    const saved = projection;
    projection = calculateProjection(
      annAndBo({
        decumulationOverrides: [
          {
            year: 2033,
            lumpSums: [
              { amount: 50000, targetAccount: "brokerage", label: "Gift" },
            ],
          },
        ],
      }),
    );
    try {
      const drawn = boDraw();
      const cell = withdrawalCell(2, "taxType", "afterTax");
      expect(cell).toHaveTextContent(`-${formatCurrency(drawn)}`);
      const tip = tooltipOf(cell);
      expect(tip).not.toContain("Gift");
      expect(tip).not.toContain("Net");
      // The brokerage cell's tooltip lists only Bo's draw too.
      cleanup();
      const brokerageTip = tooltipOf(withdrawalCell(2, "account", "brokerage"));
      expect(brokerageTip).not.toContain("Gift");
      expect(brokerageTip).not.toContain("Activity");
    } finally {
      projection = saved;
    }
  });

  it("the withdrawal total shows Bo's draws under Bo's filter", () => {
    expect(totalCell(2)).toHaveTextContent(`-${formatCurrency(boDraw())}`);
  });

  it("the withdrawal total shows no draw under Ann's filter, though Bo drew", () => {
    boDraw();
    expect(totalCell(1)).toHaveTextContent("---");
  });
});
