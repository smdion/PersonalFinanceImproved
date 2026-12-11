import { describe, it, expect, vi } from "vitest";

// Mock DB schema and imports to avoid pg driver
vi.mock("@/lib/db/schema", () => ({
  mortgageLoans: {},
  mortgageExtraPayments: {},
}));
vi.mock("@/lib/db", () => ({ db: {} }));

import {
  buildMortgageInputs,
  computeMortgageBalance,
  leftOutMortgageNotes,
  owedMortgageBalance,
} from "@/lib/pure/debts/mortgage-balance";
import { calculateMortgage } from "@/lib/pure/debts/mortgage";
import { sumBy } from "@/lib/utils/math";

// Minimal DB row factories matching schema.$inferSelect shape
function makeLoanRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    name: "Primary",
    originalLoanAmount: "280000",
    interestRate: "0.065",
    termYears: 30,
    firstPaymentDate: "2022-09-01",
    principalAndInterest: "1850.25",
    refinancedFromId: null,
    isActive: true,
    paidOffDate: null,
    apiBalance: null,
    apiBalanceDate: null,
    pmi: "0",
    insuranceAndTaxes: "0",
    totalEscrow: "0",
    propertyValuePurchase: "350000",
    propertyValueEstimated: null,
    usePurchaseOrEstimated: "purchase",
    ...overrides,
  };
}

function makeExtraPaymentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    loanId: 1,
    paymentDate: null,
    startDate: null,
    endDate: null,
    amount: "500",
    isActual: false,
    notes: null,
    ...overrides,
  };
}

describe("buildMortgageInputs", () => {
  it("converts a single loan row to calculator input", () => {
    const { loanInputs, extras } = buildMortgageInputs(
      [makeLoanRow()] as never,
      [],
    );
    expect(loanInputs).toHaveLength(1);
    expect(extras).toHaveLength(0);

    const loan = loanInputs[0]!;
    expect(loan.id).toBe(1);
    expect(loan.name).toBe("Primary");
    expect(loan.originalBalance).toBe(280000);
    expect(loan.interestRate).toBe(0.065);
    expect(loan.termMonths).toBe(360); // 30 * 12
    expect(loan.startDate).toBeInstanceOf(Date);
    expect(loan.monthlyPI).toBe(1850.25);
    expect(loan.isActive).toBe(true);
    expect(loan.refinancedFromId).toBeUndefined();
    expect(loan.paidOffDate).toBeUndefined();
    expect(loan.apiBalance).toBeUndefined();
    expect(loan.apiBalanceDate).toBeUndefined();
  });

  it("converts refinancedFromId and paidOffDate when present", () => {
    const { loanInputs } = buildMortgageInputs(
      [
        makeLoanRow({
          refinancedFromId: 5,
          paidOffDate: "2024-06-01",
        }),
      ] as never,
      [],
    );
    const loan = loanInputs[0]!;
    expect(loan.refinancedFromId).toBe(5);
    expect(loan.paidOffDate).toBeInstanceOf(Date);
  });

  it("converts apiBalance and apiBalanceDate when present", () => {
    const { loanInputs } = buildMortgageInputs(
      [
        makeLoanRow({
          apiBalance: "245000.50",
          apiBalanceDate: "2025-01-15",
        }),
      ] as never,
      [],
    );
    const loan = loanInputs[0]!;
    expect(loan.apiBalance).toBe(245000.5);
    expect(loan.apiBalanceDate).toBeInstanceOf(Date);
  });

  it("handles one-time extra payment (paymentDate set)", () => {
    const { extras } = buildMortgageInputs(
      [makeLoanRow()] as never,
      [
        makeExtraPaymentRow({
          paymentDate: "2025-03-01",
          amount: "1000",
        }),
      ] as never,
    );
    expect(extras).toHaveLength(1);
    expect(extras[0]!.loanId).toBe(1);
    expect(extras[0]!.date).toBeInstanceOf(Date);
    expect(extras[0]!.amount).toBe(1000);
  });

  it("expands recurring extra payments into monthly entries", () => {
    const { extras } = buildMortgageInputs(
      [makeLoanRow()] as never,
      [
        makeExtraPaymentRow({
          paymentDate: null,
          startDate: "2025-01-15",
          endDate: "2025-03-15",
          amount: "200",
        }),
      ] as never,
    );
    // Jan 15, Feb 15, Mar 15 = 3 months
    expect(extras).toHaveLength(3);
    expect(extras.every((e) => e.amount === 200)).toBe(true);
    expect(extras.every((e) => e.loanId === 1)).toBe(true);
  });

  it("a recurring series starting on the 31st yields one payment per month", () => {
    const { extras } = buildMortgageInputs(
      [makeLoanRow()] as never,
      [
        makeExtraPaymentRow({
          startDate: "2025-01-31",
          endDate: "2025-12-31",
        }),
      ] as never,
    );
    expect(extras).toHaveLength(12);
    expect(extras.map((e) => e.date.toISOString().slice(0, 10))).toEqual([
      "2025-01-31",
      "2025-02-28",
      "2025-03-31",
      "2025-04-30",
      "2025-05-31",
      "2025-06-30",
      "2025-07-31",
      "2025-08-31",
      "2025-09-30",
      "2025-10-31",
      "2025-11-30",
      "2025-12-31",
    ]);
  });

  it("clamps to Feb 29 in a leap year and recovers the 30th afterward", () => {
    const { extras } = buildMortgageInputs(
      [makeLoanRow()] as never,
      [
        makeExtraPaymentRow({
          startDate: "2024-01-30",
          endDate: "2024-03-30",
        }),
      ] as never,
    );
    expect(extras.map((e) => e.date.toISOString().slice(0, 10))).toEqual([
      "2024-01-30",
      "2024-02-29",
      "2024-03-30",
    ]);
  });

  it("skips extra payment with neither paymentDate nor startDate/endDate", () => {
    const { extras } = buildMortgageInputs(
      [makeLoanRow()] as never,
      [makeExtraPaymentRow()] as never,
    );
    expect(extras).toHaveLength(0);
  });

  it("handles multiple loans", () => {
    const { loanInputs } = buildMortgageInputs(
      [
        makeLoanRow({ id: 1, name: "Primary" }),
        makeLoanRow({
          id: 2,
          name: "Refi",
          originalLoanAmount: "250000",
          interestRate: "0.055",
          refinancedFromId: 1,
          isActive: true,
        }),
      ] as never,
      [],
    );
    expect(loanInputs).toHaveLength(2);
    expect(loanInputs[0]!.originalBalance).toBe(280000);
    expect(loanInputs[1]!.originalBalance).toBe(250000);
    expect(loanInputs[1]!.refinancedFromId).toBe(1);
  });

  it("handles empty inputs", () => {
    const { loanInputs, extras } = buildMortgageInputs([], []);
    expect(loanInputs).toEqual([]);
    expect(extras).toEqual([]);
  });
});

describe("computeMortgageBalance", () => {
  it("returns 0 for no loans", () => {
    const balance = computeMortgageBalance([], [], new Date("2025-03-07"));
    expect(balance).toBe(0);
  });

  it("returns a positive balance for an active loan", () => {
    const balance = computeMortgageBalance(
      [makeLoanRow()] as never,
      [],
      new Date("2025-03-07"),
    );
    expect(balance).toBeGreaterThan(0);
    expect(balance).toBeLessThan(280000);
  });

  it("returns lower balance with extra payments", () => {
    const asOf = new Date("2025-03-07");
    const balanceNoExtras = computeMortgageBalance(
      [makeLoanRow()] as never,
      [],
      asOf,
    );
    const balanceWithExtras = computeMortgageBalance(
      [makeLoanRow()] as never,
      [
        makeExtraPaymentRow({
          paymentDate: "2023-01-01",
          amount: "5000",
        }),
        makeExtraPaymentRow({
          id: 2,
          paymentDate: "2024-01-01",
          amount: "5000",
        }),
      ] as never,
      asOf,
    );
    expect(balanceWithExtras).toBeLessThan(balanceNoExtras);
  });
});

describe("computeMortgageBalance at a past date: every loan owed then", () => {
  const original = makeLoanRow({
    id: 1,
    name: "Original",
    firstPaymentDate: "2018-01-01",
    isActive: false,
  });
  const refinance = makeLoanRow({
    id: 2,
    name: "Refinance",
    originalLoanAmount: "250000",
    interestRate: "0.03",
    principalAndInterest: "1054.01",
    firstPaymentDate: "2021-06-01",
    refinancedFromId: 1,
  });
  /** One loan's balance at `date`, read as the household's only active loan. */
  const alone = (loan: Record<string, unknown>, date: string) =>
    computeMortgageBalance(
      [{ ...loan, isActive: true, refinancedFromId: null }] as never,
      [],
      new Date(date),
    );
  const chainAt = (date: string) =>
    computeMortgageBalance([original, refinance] as never, [], new Date(date));

  it("a year end before the refinance owes the original loan, not the refinance", () => {
    expect(chainAt("2019-12-31")).toBe(alone(original, "2019-12-31"));
    expect(chainAt("2019-12-31")).toBeLessThan(280_000);
  });

  it("a year end after the refinance owes only the refinance", () => {
    expect(chainAt("2021-12-31")).toBe(alone(refinance, "2021-12-31"));
  });

  it("a later loan is owed from a month before its first payment", () => {
    const second = makeLoanRow({ id: 3, firstPaymentDate: "2024-01-01" });
    const both = (date: string) =>
      computeMortgageBalance(
        [makeLoanRow(), second] as never,
        [],
        new Date(date),
      );
    // First payment Jan 1: owed from Dec 1, so the Dec 31 before holds it whole.
    expect(both("2023-11-30")).toBe(alone(makeLoanRow(), "2023-11-30"));
    expect(both("2023-12-31")).toBe(
      alone(makeLoanRow(), "2023-12-31") + 280_000,
    );
  });

  it("an inactive loan with no end date and no successor stays out, with a note naming it", () => {
    const switchedOff = makeLoanRow({ isActive: false });
    expect(
      computeMortgageBalance(
        [switchedOff] as never,
        [],
        new Date("2025-03-07"),
      ),
    ).toBe(0);
    const notes = leftOutMortgageNotes([switchedOff] as never);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("Primary");
  });

  it("an active loan is owed until its Paid Off Date, and not after", () => {
    const paidOff = makeLoanRow({ paidOffDate: "2024-06-15" });
    const at = (date: string) =>
      computeMortgageBalance([paidOff] as never, [], new Date(date));
    expect(at("2024-06-14")).toBe(alone(makeLoanRow(), "2024-06-14"));
    expect(at("2024-06-14")).toBeGreaterThan(0);
    expect(at("2024-06-15")).toBe(0);
    expect(at("2024-12-31")).toBe(0);
    expect(at("2025-03-07")).toBe(0);
  });

  it("an active loan whose Paid Off Date is ahead is owed as before", () => {
    const later = makeLoanRow({ paidOffDate: "2030-01-01" });
    expect(
      computeMortgageBalance([later] as never, [], new Date("2025-03-07")),
    ).toBe(alone(makeLoanRow(), "2025-03-07"));
  });

  it("an inactive loan's Paid Off Date ends it as before", () => {
    const ended = makeLoanRow({ isActive: false, paidOffDate: "2024-06-15" });
    const at = (date: string) =>
      computeMortgageBalance([ended] as never, [], new Date(date));
    expect(at("2024-06-14")).toBe(alone(makeLoanRow(), "2024-06-14"));
    expect(at("2024-12-31")).toBe(0);
  });

  it("a loan with an end gets no note", () => {
    expect(leftOutMortgageNotes([original, refinance] as never)).toEqual([]);
  });
});

describe("owedMortgageBalance", () => {
  it("sums the loans owed at the date from a mortgage result, as Net Worth does", () => {
    const rows = [
      makeLoanRow(),
      makeLoanRow({ id: 3, firstPaymentDate: "2024-01-01" }),
    ] as never;
    const { loanInputs, extras } = buildMortgageInputs(rows, []);
    const at = (date: string) => {
      const asOfDate = new Date(date);
      const result = calculateMortgage({
        loans: loanInputs,
        extraPayments: extras,
        whatIfScenarios: [],
        asOfDate,
      });
      const owed = owedMortgageBalance(result, asOfDate);
      expect(owed).toBe(computeMortgageBalance(rows, [], asOfDate));
      return { owed, every: sumBy(result.loans, (l) => l.currentBalance) };
    };
    // The second loan's first payment is Jan 1: not owed on Nov 30, owed on Dec 31.
    const before = at("2023-11-30");
    expect(before.owed).toBeLessThan(before.every);
    const after = at("2023-12-31");
    expect(after.owed).toBe(after.every);
  });
});
