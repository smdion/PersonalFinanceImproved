/** A refinance's original loan is found by its own chain (`refinancedFromId`), never by an
 *  unrelated paid-off loan; each active loan carries its own chain and months saved. */
import { describe, it, expect } from "vitest";
import { calculateMortgage } from "@/lib/pure/debts/mortgage";
import { refinanceChain } from "@/lib/pure/debts/refinance-chain";
import type { MortgageLoanInput } from "@/lib/pure/debts/mortgage.types";
import { AS_OF_DATE } from "../fixtures";

/** A made-up house sold years ago: paid off, never refinanced. */
const oldHouse: MortgageLoanInput = {
  id: 1,
  name: "Old House",
  originalBalance: 150000,
  interestRate: 0.05,
  termMonths: 360,
  startDate: new Date("2010-01-01"),
  monthlyPI: 805.23,
  paidOffDate: new Date("2015-06-30"),
  isActive: false,
};
const firstLoan: MortgageLoanInput = {
  id: 2,
  name: "First Mortgage",
  originalBalance: 300000,
  interestRate: 0.065,
  termMonths: 360,
  startDate: new Date("2018-01-01"),
  monthlyPI: 1896.2,
  isActive: false,
};
const refi: MortgageLoanInput = {
  id: 3,
  name: "Refi",
  originalBalance: 270000,
  interestRate: 0.03,
  termMonths: 180,
  startDate: new Date("2021-03-01"),
  monthlyPI: 1864.6,
  refinancedFromId: 2,
  isActive: true,
};

const run = (loans: MortgageLoanInput[]) =>
  calculateMortgage({
    loans,
    extraPayments: [],
    whatIfScenarios: [],
    asOfDate: AS_OF_DATE,
  });
const ofLoan = (loans: MortgageLoanInput[], id: number) =>
  run(loans).loans.find((l) => l.loanId === id)!;

describe("refinanceChain", () => {
  it("walks back from the loan, oldest first, leaving loans outside the chain out", () => {
    expect(refinanceChain([oldHouse, firstLoan, refi], 3)).toEqual([2, 3]);
  });

  it("is empty for a loan that refinanced nothing", () => {
    expect(
      refinanceChain([oldHouse, { ...refi, refinancedFromId: undefined }], 3),
    ).toEqual([]);
  });

  it("ends at the last loan present when a predecessor is gone", () => {
    const loans = [{ ...firstLoan, refinancedFromId: 99 }, refi];
    expect(refinanceChain(loans, 3)).toEqual([2, 3]);
  });

  it("ends at an active predecessor: the root must be inactive", () => {
    expect(refinanceChain([{ ...firstLoan, isActive: true }, refi], 3)).toEqual(
      [],
    );
    const middle = { ...refi, id: 4, refinancedFromId: 2 };
    const loans = [firstLoan, middle, { ...refi, refinancedFromId: 4 }];
    expect(refinanceChain(loans, 3)).toEqual([]);
  });

  it("is empty for a cycle, which has no root", () => {
    const self = { ...firstLoan, refinancedFromId: 2 };
    expect(refinanceChain([self, refi], 3)).toEqual([]);
    const a = { ...firstLoan, refinancedFromId: 4 };
    const b = { ...firstLoan, id: 4, refinancedFromId: 2 };
    expect(refinanceChain([a, b, refi], 3)).toEqual([]);
  });
});

describe("calculateMortgage: months saved over the active loan's own chain", () => {
  it("an unrelated paid-off loan listed first changes nothing", () => {
    const withOld = ofLoan([oldHouse, firstLoan, refi], 3);
    const without = ofLoan([firstLoan, refi], 3);
    expect(withOld.refinance).toEqual(without.refinance);
    expect(withOld.refinance?.chain).toEqual([2, 3]);
    expect(withOld.refinance!.monthsSavedByRefi).toBeGreaterThan(0);
  });

  it("an active loan that refinanced nothing has no refinance, beside a paid-off loan", () => {
    const own = { ...refi, refinancedFromId: undefined };
    expect(ofLoan([oldHouse, own], 3).refinance).toBeUndefined();
  });

  it("an active predecessor or a cycle gives no refinance figures", () => {
    expect(
      ofLoan([{ ...firstLoan, isActive: true }, refi], 3).refinance,
    ).toBeUndefined();
    const self = { ...firstLoan, refinancedFromId: 2 };
    expect(ofLoan([self, refi], 3).refinance).toBeUndefined();
  });

  it("each active loan carries its own chain", () => {
    const rentalFirst = { ...firstLoan, id: 4, name: "Rental First" };
    const rentalRefi = {
      ...refi,
      id: 5,
      name: "Rental Refi",
      refinancedFromId: 4,
    };
    const result = run([oldHouse, firstLoan, refi, rentalFirst, rentalRefi]);
    const chains = result.loans.map((l) => l.refinance?.chain);
    expect(chains).toEqual([
      [2, 3],
      [4, 5],
    ]);
  });

  it("total months saved is the refinance's plus the extras'", () => {
    const r = ofLoan([firstLoan, refi], 3);
    expect(r.refinance!.totalMonthsSaved).toBe(
      r.refinance!.monthsSavedByRefi + r.monthsAheadOfSchedule,
    );
  });
});
