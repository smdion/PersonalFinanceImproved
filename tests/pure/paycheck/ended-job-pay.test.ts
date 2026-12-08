/**
 * An ended job's pay in the year it ended (endedJobPay): its checks paid through its last day, a
 * bonus dated on or before it and its federally taxable other pay. Figures are worked by hand.
 */
import { describe, expect, it } from "vitest";
import { endedJobPay } from "@/lib/pure/paycheck/ended-job-pay";
import type { EarningLine } from "@/lib/pure/paycheck/paycheck.types";

/** Paid monthly on the 1st from its start, 2026-03-01, to 2026-06-30. */
const monthly = {
  payPeriod: "monthly" as const,
  anchorPayDate: null,
  startDate: "2026-03-01",
  endDate: "2026-06-30",
  bonusMonth: null,
  bonusDayOfMonth: null,
};

/** 60,000 a year and a 5,000 bonus, no other pay. */
const terms = { salary: 60_000, bonusGross: 5_000, earnings: [] };

const line = (
  amount: number,
  isCash: boolean,
  federalTaxable: boolean,
): EarningLine => ({
  name: isCash ? "Shift pay" : "Group life",
  amount,
  isCash,
  federalTaxable,
  ficaTaxable: federalTaxable,
});

describe("endedJobPay", () => {
  // Paydays Mar 1 to Jun 1: 4 checks, 60,000 × 4/12 = 20,000. A bonus with
  // no date isn't counted.
  it("a job started and ended this year: its 4 monthly checks, 20,000; an undated bonus left out", () => {
    const pay = endedJobPay(monthly, terms);
    expect(pay.checks).toBe(4);
    expect(pay.bonusPaid).toBe(false);
    expect(pay.bonusUndated).toBe(true);
    expect(pay.wages).toBeCloseTo(20_000, 6);
  });

  // Dated June 30, its last day: paid on its last check, Jun 1 (no payday
  // after its end): 20,000 + 5,000 = 25,000. Dated July 1: not its pay.
  it("a bonus dated on its last day is paid, 25,000; one dated the day after is not", () => {
    const onLastDay = { ...monthly, bonusMonth: 6, bonusDayOfMonth: 30 };
    expect(endedJobPay(onLastDay, terms).wages).toBeCloseTo(25_000, 6);
    const after = { ...monthly, bonusMonth: 7, bonusDayOfMonth: 1 };
    expect(endedJobPay(after, terms).wages).toBeCloseTo(20_000, 6);
  });

  // Federally taxable other pay on each of its 4 checks, cash (150) or
  // imputed (40), adds 4 × 190 = 760; 30 cash that isn't federally taxable
  // adds none: 20,000 + 760 = 20,760.
  it("its taxable other pay counts, cash or imputed; untaxed pay doesn't: 20,760", () => {
    const earnings = [
      line(150, true, true),
      line(40, false, true),
      line(30, true, false),
    ];
    expect(endedJobPay(monthly, { ...terms, earnings }).wages).toBeCloseTo(
      20_760,
      6,
    );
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
      { salary: 135_000, bonusGross: 0, earnings: [] },
    );
    expect(pay.salaryDivisor).toBe(27);
    expect(pay.checks).toBe(5);
    expect(pay.wages).toBeCloseTo(25_000, 6);
  });
});
