/**
 * An ended job's pay in the year it ended (endedJobPay): its checks paid through its last day and
 * a bonus dated on or before it. Figures are worked by hand.
 */
import { describe, expect, it } from "vitest";
import { endedJobPay } from "@/lib/pure/paycheck/ended-job-pay";

/** Paid monthly on the 1st from its start, 2026-03-01, to 2026-06-30. */
const monthly = {
  payPeriod: "monthly" as const,
  anchorPayDate: null,
  startDate: "2026-03-01",
  endDate: "2026-06-30",
  bonusMonth: null,
  bonusDayOfMonth: null,
};

describe("endedJobPay", () => {
  // Paydays Mar 1 to Jun 1: 4 checks, 60,000 × 4/12 = 20,000. A bonus with
  // no date isn't counted.
  it("a job started and ended this year: its 4 monthly checks, 20,000; an undated bonus left out", () => {
    const pay = endedJobPay(monthly, 60_000, 5_000);
    expect(pay.checks).toBe(4);
    expect(pay.bonusPaid).toBe(false);
    expect(pay.bonusUndated).toBe(true);
    expect(pay.gross).toBeCloseTo(20_000, 6);
  });

  // Dated June 30, its last day: paid on its last check, Jun 1 (no payday
  // after its end): 20,000 + 5,000 = 25,000. Dated July 1: not its pay.
  it("a bonus dated on its last day is paid, 25,000; one dated the day after is not", () => {
    const onLastDay = { ...monthly, bonusMonth: 6, bonusDayOfMonth: 30 };
    expect(endedJobPay(onLastDay, 60_000, 5_000).gross).toBeCloseTo(25_000, 6);
    const after = { ...monthly, bonusMonth: 7, bonusDayOfMonth: 1 };
    expect(endedJobPay(after, 60_000, 5_000).gross).toBeCloseTo(20_000, 6);
  });

  // Biweekly from 2026-01-01: 27 paydays in 2026 (Jan 1 + 26 × 14 days =
  // Dec 31). To Feb 28: Jan 1, 15, 29, Feb 12, 26, 5 checks. Divided by the
  // year's paydays: 135,000 × 5/27 = 25,000.
  it("an entry that divides by the year's paydays: 5 of 27 checks, 25,000", () => {
    const pay = endedJobPay(
      {
        payPeriod: "biweekly",
        salaryDivisor: "paydays",
        anchorPayDate: "2026-01-01",
        startDate: "2015-01-01",
        endDate: "2026-02-28",
        bonusMonth: null,
        bonusDayOfMonth: null,
      },
      135_000,
      0,
    );
    expect(pay.salaryDivisor).toBe(27);
    expect(pay.checks).toBe(5);
    expect(pay.gross).toBeCloseTo(25_000, 6);
  });
});
