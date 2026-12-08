import { describe, it, expect } from "vitest";
import {
  addMonths,
  leftOutLoanNotes,
  loanEndDate,
} from "@/lib/pure/debts/loan-dates";
import { calculateMortgage } from "@/lib/pure/debts/mortgage";
import type { MortgageLoanInput } from "@/lib/pure/debts/mortgage.types";

function loan(overrides: Partial<MortgageLoanInput> = {}): MortgageLoanInput {
  return {
    id: 1,
    name: "First loan",
    originalBalance: 200_000,
    interestRate: 0.05,
    termMonths: 360,
    startDate: new Date("2015-03-01"),
    monthlyPI: 1073.64,
    isActive: false,
    ...overrides,
  };
}

const refinance = loan({
  id: 2,
  name: "Refinance",
  startDate: new Date("2020-07-01"),
  refinancedFromId: 1,
  isActive: true,
});

describe("addMonths", () => {
  it("clamps the 31st to the target month's last day", () => {
    expect(addMonths(new Date("2024-01-31"), 1).toISOString()).toBe(
      "2024-02-29T12:00:00.000Z",
    );
  });
});

describe("loanEndDate", () => {
  it("a payoff date is the end", () => {
    const paidOff = new Date("2019-05-15");
    expect(loanEndDate(loan({ paidOffDate: paidOff }), [loan()])).toBe(paidOff);
  });

  it("a refinanced loan ends a month before the refinance's first payment", () => {
    const end = loanEndDate(loan(), [loan(), refinance]);
    expect(end?.toISOString().slice(0, 10)).toBe("2020-06-01");
  });

  it("with neither, no date says when it stopped", () => {
    expect(loanEndDate(loan(), [loan()])).toBeUndefined();
  });
});

describe("leftOutLoanNotes", () => {
  it("names an inactive loan with no payoff date and no refinance", () => {
    const notes = leftOutLoanNotes([loan()]);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("First loan");
    expect(notes[0]).toContain("payoff date");
  });

  it("names no loan that has an end, nor an active loan", () => {
    expect(
      leftOutLoanNotes([
        loan(),
        refinance,
        loan({ id: 3, paidOffDate: new Date("2012-01-01") }),
        loan({ id: 4, isActive: true }),
      ]),
    ).toEqual([]);
  });

  it("calculateMortgage carries the note in its warnings (Liabilities)", () => {
    const result = calculateMortgage({
      loans: [loan(), loan({ id: 5, name: "Current", isActive: true })],
      extraPayments: [],
      whatIfScenarios: [],
      asOfDate: new Date("2025-03-07"),
    });
    expect(result.warnings).toEqual(leftOutLoanNotes([loan()]));
  });
});
