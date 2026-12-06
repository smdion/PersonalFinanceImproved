/**
 * A Relocation comparison's params and the Simulation's asset-class
 * overrides as a save writes them: ids are row ids, dollars in whole cents,
 * rates and down payments fractions, a loan 0-50 years, and an override
 * within the range the Simulation takes.
 */
import { describe, it, expect } from "vitest";
import { relocationScenarioParamsSchema } from "@/lib/db/shapes/relocation-scenario";
import { assetClassOverrideSchema } from "@/lib/db/shapes/asset-class-override";

const params = (overrides: Record<string, unknown> = {}) => ({
  currentProfileId: 1,
  currentBudgetColumn: 0,
  currentExpenseOverride: null,
  relocationProfileId: 2,
  relocationBudgetColumn: 1,
  relocationExpenseOverride: 4_200.005,
  yearAdjustments: [],
  largePurchases: [],
  currentContributionProfileId: null,
  relocationContributionProfileId: null,
  ...overrides,
});

const purchase = (overrides: Record<string, unknown>) => ({
  name: "Invented house",
  purchasePrice: 400_000,
  purchaseYear: 2030,
  ...overrides,
});

describe("relocationScenarioParamsSchema", () => {
  it("rounds a dollar amount to whole cents", () => {
    expect(
      relocationScenarioParamsSchema.parse(params()).relocationExpenseOverride,
    ).toBe(4_200.01);
  });

  it.each([
    ["currentProfileId", { currentProfileId: 0 }],
    ["relocationBudgetColumn", { relocationBudgetColumn: 1.5 }],
    ["currentExpenseOverride", { currentExpenseOverride: 1e13 }],
  ])("refuses %s out of range", (field, overrides) => {
    const result = relocationScenarioParamsSchema.safeParse(params(overrides));
    expect(result.error?.issues[0]?.path).toEqual([field]);
  });

  it.each([
    ["downPaymentPercent", 20],
    ["loanRate", 6.5],
    ["loanTermYears", 51],
  ])("refuses a large purchase's %s out of range", (field, sent) => {
    const result = relocationScenarioParamsSchema.safeParse(
      params({ largePurchases: [purchase({ [field]: sent })] }),
    );
    expect(result.error?.issues[0]?.path).toEqual(["largePurchases", 0, field]);
  });

  it.each([["purchasePrice"], ["ongoingMonthlyCost"], ["saleProceeds"]])(
    "refuses a large purchase's negative %s",
    (field) => {
      const result = relocationScenarioParamsSchema.safeParse(
        params({ largePurchases: [purchase({ [field]: -1 })] }),
      );
      expect(result.error?.issues[0]?.path).toEqual([
        "largePurchases",
        0,
        field,
      ]);
    },
  );
});

describe("assetClassOverrideSchema", () => {
  it("takes an override within the Simulation's range", () => {
    expect(
      assetClassOverrideSchema.safeParse({
        id: 3,
        meanReturn: 0.07,
        stdDev: 0.15,
      }).success,
    ).toBe(true);
  });

  it.each([{ id: 3, meanReturn: 0.31 }, { id: 3, stdDev: -0.01 }, { id: 0 }])(
    "refuses %o",
    (override) => {
      expect(assetClassOverrideSchema.safeParse(override).success).toBe(false);
    },
  );
});
