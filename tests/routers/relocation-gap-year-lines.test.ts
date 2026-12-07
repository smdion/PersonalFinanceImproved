/**
 * projection.computeRelocationFiProjection in a gap year: the current
 * scenario spends its Budget Profile, so a budget line linked to a
 * contribution account leaves the year's spending (`gapYearNeed`), as the
 * money it stands for is saved. The relocation scenario's typed amount has
 * no lines. A household of two (el-h2) where Robin retires at 64 in 2028
 * and Quinn works on; Quinn saves $1,500/mo to a Portfolio brokerage, which
 * a gap year funds from the pay its spending leaves.
 */
import "./setup-mocks";
import "../baseline/mocks";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createTestCaller } from "./setup-app";
import { seedHousehold, type Household } from "../baseline/seed";
import { LEDGER_HOUSEHOLDS } from "../baseline/households-ledgers";
import { BASELINE_NOW } from "../baseline/router-suite";

const SAVING_LINE = "Brokerage saving";
/** Robin is away and Quinn's pay alone funds the saving. */
const GAP_YEARS = [2028, 2029, 2030];

/** el-h2 spending $4,000/mo plus the $1,500/mo saving line. */
function withPortfolioSaving(): Household {
  const h = LEDGER_HOUSEHOLDS.find((x) => x.key === "el-h2")!;
  return {
    ...h,
    budget: [
      ...h.budget.map((b) => ({ ...b, monthly: 4000 })),
      {
        category: "Savings",
        subcategory: SAVING_LINE,
        monthly: 1500,
        essential: false,
      },
    ],
    accounts: [
      ...h.accounts,
      {
        key: "B-brokerage",
        perf: {
          institution: "Index Brokerage",
          accountType: "brokerage",
          owner: "B",
          ownershipType: "individual",
          parentCategory: "Portfolio",
          costBasis: "50000",
        },
        snapshot: [{ owner: "B", taxType: "afterTax", amount: "80000" }],
        contrib: [
          {
            job: null,
            person: "B",
            accountType: "brokerage",
            taxTreatment: "after_tax",
            parentCategory: "Portfolio",
            employerMatchType: "none",
            value: "1500",
            method: "fixed_monthly",
          },
        ],
      },
    ],
  };
}

/** Each gap year's contributions, current and relocation; the relocation
 *  scenario types $4,000/mo, the current budget less its saving line. */
async function gapYearContributions(linked: boolean) {
  const { caller, cleanup } = await createTestCaller();
  try {
    const ids = await seedHousehold(caller, withPortfolioSaving());
    if (linked) {
      const items = (await caller.budget.computeActiveSummary({}))?.rawItems;
      const line = items?.find((i) => i.subcategory === SAVING_LINE);
      await caller.budget.linkContributionAccount({
        budgetItemId: line!.id,
        contributionAccountId: ids.contrib.at(-1)!,
      });
    }
    const result = await caller.projection.computeRelocationFiProjection({
      currentProfileId: ids.budgetProfile,
      currentBudgetColumn: 0,
      currentExpenseOverride: null,
      relocationProfileId: ids.budgetProfile,
      relocationBudgetColumn: 0,
      relocationExpenseOverride: 4000,
      yearAdjustments: [],
      largePurchases: [],
      currentContributionProfileId: ids.contributionProfile,
      relocationContributionProfileId: ids.contributionProfile,
      salaryProfileId: ids.salaryProfile,
      moveYear: null,
    });
    if (!result || !("projectionRows" in result))
      throw new Error("no projection");
    return GAP_YEARS.map((year) => {
      const row = result.projectionRows!.find((r) => r.year === year)!;
      return {
        year,
        current: row.currentContribution,
        relocation: row.relocationContribution,
      };
    });
  } finally {
    await cleanup();
  }
}

describe("relocation FI projection: a gap year's linked lines", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: BASELINE_NOW });
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  // Not spent: the current scenario saves what the relocation does.
  it("a linked saving line leaves the gap year's spending", async () => {
    for (const row of await gapYearContributions(true))
      expect(row.current, String(row.year)).toBeCloseTo(row.relocation, 2);
  });

  // Spent: the current scenario's saving is cut by the need it adds.
  it("an unlinked saving line stays in the gap year's spending", async () => {
    for (const row of await gapYearContributions(false))
      expect(row.current, String(row.year)).toBeLessThan(row.relocation);
  });
});
