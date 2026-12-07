/**
 * A set bonus belongs to the year it was set for. As of TEST_NOW (2026-03-07), a bonus set for
 * 2025 gives way to the formula on Paycheck and in the salary history's current year; one set
 * for 2026 counts. Invented household only: 100,000 at 10% is a 10,000 formula bonus.
 */
import "./setup-mocks";
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
}));

import {
  adminSession,
  createTestCallerFor,
  seedJob,
  seedPerson,
} from "./setup";
import { historicalRouter } from "@/server/routers/historical";
import { paycheckRouter } from "@/server/routers/paycheck";

const createTestCaller = createTestCallerFor({
  historical: historicalRouter,
  paycheck: paycheckRouter,
});

/** Paycheck's household bonus and the history's current-year bonus, with a set 5,000 for `year`. */
async function bonusesWithSetBonusFor(year: number) {
  const ctx = await createTestCaller(adminSession);
  try {
    const personId = await seedPerson(ctx.db, "Set Bonus", "1985-06-15");
    seedJob(ctx.db, personId, {
      annualSalary: "100000",
      bonusPercent: "0.10",
      bonusOverride: { amount: 5_000, year },
      payPeriod: "biweekly",
      w4FilingStatus: "Single",
    });
    const paycheck = await ctx.caller.paycheck.computeSummary();
    const history = await ctx.caller.historical.computeSummary();
    const row = history.history.find((h) => h.year === 2026);
    return {
      paycheck: paycheck.householdIncome?.bonus,
      history: row?.salaryDetails["Set Bonus"]?.bonus,
    };
  } finally {
    ctx.cleanup();
  }
}

/** Paycheck priced on 2025 in zone `tz`, for a job that ended 2025-12-31 with 5,000 set for 2025:
 *  the year's earnings and what the ended job withheld. */
async function endedJobYearIn(tz: string) {
  const zone = process.env.TZ;
  process.env.TZ = tz;
  const ctx = await createTestCaller(adminSession);
  try {
    const personId = await seedPerson(ctx.db, "Ended Job", "1985-06-15");
    seedJob(ctx.db, personId, {
      annualSalary: "100000",
      bonusPercent: "0.10",
      bonusOverride: { amount: 5_000, year: 2025 },
      bonusMonth: 6,
      bonusDayOfMonth: 15,
      endDate: "2025-12-31",
      payPeriod: "biweekly",
      w4FilingStatus: "Single",
    });
    const paycheck = await ctx.caller.paycheck.computeSummary({
      taxYearOverride: 2025,
    });
    const [person] = paycheck.people;
    return {
      income: paycheck.householdIncome,
      withheld:
        person && "endedWithheld" in person ? person.endedWithheld : null,
    };
  } finally {
    ctx.cleanup();
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
}

describe("a set bonus and its year", () => {
  it("set for 2025, read in 2026: Paycheck and the salary history read the formula's 10,000", async () => {
    expect(await bonusesWithSetBonusFor(2025)).toEqual({
      paycheck: 10_000,
      history: 10_000,
    });
  });

  it("a job ended 2025-12-31 with a bonus set for 2025, priced on 2025: the set 5,000 and the same year in every zone", async () => {
    const zones = ["UTC", "America/Chicago", "Pacific/Kiritimati"];
    const years = [];
    for (const tz of zones) years.push(await endedJobYearIn(tz));
    expect(years[0]?.income?.bonus).toBe(5_000);
    for (const year of years.slice(1)) expect(year).toEqual(years[0]);
  });

  it("set for 2026, read in 2026: both read the set 5,000", async () => {
    expect(await bonusesWithSetBonusFor(2026)).toEqual({
      paycheck: 5_000,
      history: 5_000,
    });
  });
});
