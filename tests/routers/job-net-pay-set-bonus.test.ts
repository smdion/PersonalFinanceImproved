/**
 * A job's stored net pay per check (extra-paycheck routing) reads this year's bonus, the set one
 * when there is one, as Paycheck does. The bonus is paid on its own check, so a regular check's
 * net pay is the same with or without it. Invented household only.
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
import {
  computeJobNetPayPerCheck,
  requireJobNetPay,
} from "@/server/services/paycheck/job-net-pay";

const createTestCaller = createTestCallerFor({});

const AS_OF = new Date("2026-03-07T12:00:00");

/** Net pay per check for 100,000 a year at a 10% bonus, with a set bonus or none. */
async function netPayWith(bonusOverride: number | null) {
  const ctx = await createTestCaller(adminSession);
  try {
    const personId = await seedPerson(ctx.db, "Set Bonus", "1985-06-15");
    const jobId = seedJob(ctx.db, personId, {
      annualSalary: "100000",
      bonusPercent: "0.10",
      bonusOverride,
      payPeriod: "biweekly",
      w4FilingStatus: "Single",
    });
    return requireJobNetPay(
      await computeJobNetPayPerCheck(ctx.rawDb, jobId, AS_OF),
    ).netPayPerCheck;
  } finally {
    ctx.cleanup();
  }
}

describe("job net pay per check with a set bonus", () => {
  it("a set 4,000 bonus leaves a regular check's net pay unchanged", async () => {
    expect(await netPayWith(4_000)).toBe(await netPayWith(null));
  });
});
