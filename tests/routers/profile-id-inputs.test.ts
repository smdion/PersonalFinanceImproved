/**
 * A profile id a query takes is a row id (zId): a whole number from 1 to
 * what an integer column holds. 0, a negative id and one past int4 are
 * refused as input, before anything is read.
 */
import "./setup-mocks";
import { describe, it, expect } from "vitest";
import { createTestCallerFor } from "./setup";
import { zPaycheckSummaryInput } from "@/server/services/paycheck/paycheck-setup";
import { zContributionSummaryInput } from "@/server/services/contributions/summary";
import { zRelocationAnalysisInput } from "@/server/services/projection/relocation-analysis";
import { zYearEndTargeting } from "@/lib/pure/net-worth/year-end-targeting.schema";
import { zBudgetActiveSummaryInput } from "@/server/services/budget/active-summary";
import { savingsRouter } from "@/server/routers/savings";

const createTestCaller = createTestCallerFor({
  savings: savingsRouter,
});

const NOT_ROW_IDS = [0, -3, 2_147_483_648];

describe("profile id inputs", () => {
  it.each(NOT_ROW_IDS)(
    "the summary and year-end inputs refuse profile id %s",
    (id) => {
      for (const key of ["contributionProfileId", "salaryProfileId"])
        for (const input of [zPaycheckSummaryInput, zContributionSummaryInput])
          expect(input.safeParse({ [key]: id }).success).toBe(false);
      expect(zYearEndTargeting.safeParse({ budgetProfileId: id }).success).toBe(
        false,
      );
    },
  );

  it.each([...NOT_ROW_IDS, 1.5])(
    "the active budget summary refuses budget profile id %s",
    (id) => {
      const accepts = (profileId: number) =>
        zBudgetActiveSummaryInput.safeParse({ profileId }).success;
      expect(accepts(1)).toBe(true);
      expect(accepts(id)).toBe(false);
    },
  );

  it.each(NOT_ROW_IDS)(
    "the relocation analysis refuses Salary Profile id %s",
    (id) => {
      const base = {
        currentProfileId: 1,
        currentBudgetColumn: 0,
        relocationProfileId: 1,
        relocationBudgetColumn: 0,
      };
      expect(zRelocationAnalysisInput.safeParse(base).success).toBe(true);
      expect(
        zRelocationAnalysisInput.safeParse({ ...base, salaryProfileId: id })
          .success,
      ).toBe(false);
    },
  );

  it.each(NOT_ROW_IDS)(
    "a goal's profile funding refuses profile id %s",
    async (id) => {
      const { caller, cleanup } = await createTestCaller();
      try {
        await expect(
          caller.savings.goalProfileAllocations.list({ profileId: id }),
        ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      } finally {
        cleanup();
      }
    },
  );
});
