import { describe, it, expect } from "vitest";
import { calculateMortgage } from "@/lib/pure/debts/mortgage";
import { isLoanOwed } from "@/lib/pure/debts/loan-dates";
import type { MortgageInput } from "@/lib/pure/debts/mortgage.types";
import { AS_OF_DATE } from "../fixtures";

describe("calculateMortgage", () => {
  // Simplified mortgage for testing — a $280,000 loan at 6.5% for 30 years
  const baseLoan = {
    id: 1,
    name: "Primary Mortgage",
    originalBalance: 280000,
    interestRate: 0.065,
    termMonths: 360,
    startDate: new Date("2022-09-01"),
    monthlyPI: 1769.79, // standard 30yr P&I at 6.5% (answer-key household/C6)
    isActive: true,
  };

  describe("basic amortization", () => {
    const input: MortgageInput = {
      loans: [baseLoan],
      extraPayments: [],
      whatIfScenarios: [],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("returns one active loan result", () => {
      expect(result.loans).toHaveLength(1);
    });

    it("computes current balance less than original", () => {
      const loan = result.loans[0]!;
      expect(loan.currentBalance).toBeLessThan(280000);
      expect(loan.currentBalance).toBeGreaterThan(0);
    });

    it("computes payoff percentage", () => {
      const loan = result.loans[0]!;
      // ~2.5 years in, mostly interest, so payoff% is small
      expect(loan.payoffPercent).toBeGreaterThan(0);
      expect(loan.payoffPercent).toBeLessThan(0.1);
    });

    it("generates full amortization schedule", () => {
      const loan = result.loans[0]!;
      // Standard 30yr = 360 months
      expect(loan.amortizationSchedule.length).toBe(360);
    });

    it("first month has mostly interest", () => {
      const first = result.loans[0]!.amortizationSchedule[0]!;
      // Interest = $280,000 * 6.5%/12 = $1,516.67
      expect(first.interest).toBeCloseTo(1516.67, 0);
      expect(first.principal).toBeLessThan(first.interest);
    });

    it("last month has zero or near-zero balance", () => {
      const schedule = result.loans[0]!.amortizationSchedule;
      const last = schedule[schedule.length - 1]!;
      expect(last.balance).toBe(0);
    });

    it("total interest paid over life is positive", () => {
      const loan = result.loans[0]!;
      expect(loan.totalInterestLife).toBeGreaterThan(0);
    });

    it("total interest paid matches sum of schedule interest entries", () => {
      const loan = result.loans[0]!;
      const scheduleInterest = loan.amortizationSchedule.reduce(
        (s, e) => s + e.interest,
        0,
      );
      expect(loan.totalInterestLife).toBeCloseTo(scheduleInterest, 2);
    });

    it("each month has positive principal and interest", () => {
      const loan = result.loans[0]!;
      for (const entry of loan.amortizationSchedule) {
        expect(entry.principal).toBeGreaterThan(0);
        expect(entry.interest).toBeGreaterThanOrEqual(0);
      }
    });

    it("balance decreases monotonically", () => {
      const loan = result.loans[0]!;
      let prevBalance = loan.amortizationSchedule[0]!.balance;
      for (let i = 1; i < loan.amortizationSchedule.length; i++) {
        const entry = loan.amortizationSchedule[i]!;
        expect(entry.balance).toBeLessThanOrEqual(prevBalance);
        prevBalance = entry.balance;
      }
    });

    it("payoff date is roughly 30 years from start", () => {
      const loan = result.loans[0]!;
      const years =
        (loan.payoffDate.getTime() - baseLoan.startDate.getTime()) /
        (365.25 * 24 * 60 * 60 * 1000);
      expect(years).toBeCloseTo(30, 0);
    });

    it("remainingMonths is positive for in-progress loan", () => {
      const loan = result.loans[0]!;
      expect(loan.remainingMonths).toBeGreaterThan(0);
    });

    it("totalInterestPaid reflects interest up to asOfDate", () => {
      const loan = result.loans[0]!;
      expect(loan.totalInterestPaid).toBeGreaterThan(0);
      expect(loan.totalInterestPaid).toBeLessThan(loan.totalInterestLife);
    });
  });

  describe("extra payments", () => {
    const input: MortgageInput = {
      loans: [baseLoan],
      extraPayments: [
        { loanId: 1, date: new Date("2023-06-01"), amount: 5000 },
        { loanId: 1, date: new Date("2024-01-01"), amount: 10000 },
      ],
      whatIfScenarios: [],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("reduces total interest compared to no extras", () => {
      expect(result.loans[0]!.totalInterestSaved).toBeGreaterThan(0);
    });

    it("shows months ahead of schedule", () => {
      expect(result.loans[0]!.monthsAheadOfSchedule).toBeGreaterThan(0);
    });

    it("schedule is shorter than 360 months", () => {
      expect(result.loans[0]!.amortizationSchedule.length).toBeLessThan(360);
    });

    it("extra payment months show non-zero extraPayment", () => {
      const schedule = result.loans[0]!.amortizationSchedule;
      const hasExtra = schedule.some((e) => e.extraPayment > 0);
      expect(hasExtra).toBe(true);
    });

    it("lower current balance than no-extras scenario", () => {
      const noExtrasInput: MortgageInput = {
        loans: [baseLoan],
        extraPayments: [],
        whatIfScenarios: [],
        asOfDate: AS_OF_DATE,
      };
      const noExtrasResult = calculateMortgage(noExtrasInput);
      expect(result.loans[0]!.currentBalance).toBeLessThan(
        noExtrasResult.loans[0]!.currentBalance,
      );
    });

    it("totalMonthsSaved equals monthsSavedByExtras when no refinancing", () => {
      // Single loan with no refi chain — totalMonthsSaved should equal monthsAheadOfSchedule.
      expect(result.totalMonthsSaved).toBe(result.monthsSavedByExtras);
      expect(result.monthsSavedByRefi).toBe(0);
      expect(result.totalMonthsSaved).toBe(
        result.loans[0]!.monthsAheadOfSchedule,
      );
    });
  });

  describe("negative extra payment warning", () => {
    const input: MortgageInput = {
      loans: [baseLoan],
      extraPayments: [
        { loanId: 1, date: new Date("2023-06-01"), amount: -100 },
      ],
      whatIfScenarios: [],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("warns about negative extra payments", () => {
      expect(result.warnings.length).toBeGreaterThan(0);
      expect(result.warnings.some((w) => w.includes("negative"))).toBe(true);
    });

    it("ignores negative extra payments in schedule", () => {
      const schedule = result.loans[0]!.amortizationSchedule;
      // No entry should have negative extra payment
      for (const entry of schedule) {
        expect(entry.extraPayment).toBeGreaterThanOrEqual(0);
      }
    });
  });

  describe("a P&I that never pays off the loan", () => {
    // 100,000 at 6%: the first month's interest is 500 (household/C15).
    const warningsAt = (monthlyPI: number) =>
      calculateMortgage({
        loans: [
          {
            ...baseLoan,
            originalBalance: 100_000,
            interestRate: 0.06,
            monthlyPI,
          },
        ],
        extraPayments: [],
        whatIfScenarios: [],
        asOfDate: AS_OF_DATE,
      }).warnings;

    it("warns when the P&I is no more than the first month's interest", () => {
      for (const monthlyPI of [500, 400, 0]) {
        const warnings = warningsAt(monthlyPI);
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain(baseLoan.name);
        expect(warnings[0]).toContain("never pays off the loan");
      }
    });

    it("says nothing once the P&I is above it", () => {
      expect(warningsAt(500.01)).toEqual([]);
    });

    it("reads the schedule's own first-month interest, to the cent", () => {
      // 1,080 at 4.75%: the schedule's row 1 charges 4.28 of interest.
      const loan = {
        ...baseLoan,
        originalBalance: 1_080,
        interestRate: 0.0475,
        monthlyPI: 4.28,
      };
      const result = calculateMortgage({
        loans: [loan],
        extraPayments: [],
        whatIfScenarios: [],
        asOfDate: AS_OF_DATE,
      });
      expect(result.loans[0]!.amortizationSchedule[0]!.interest).toBe(4.28);
      expect(result.warnings).toHaveLength(1);
    });

    it("says nothing for a loan with no balance", () => {
      const result = calculateMortgage({
        loans: [{ ...baseLoan, originalBalance: 0, monthlyPI: 0 }],
        extraPayments: [],
        whatIfScenarios: [],
        asOfDate: AS_OF_DATE,
      });
      expect(result.warnings).toEqual([]);
    });
  });

  describe("extra payments that land on no payment", () => {
    const run = (loans: MortgageInput["loans"], dates: string[]): string[] =>
      calculateMortgage({
        loans,
        extraPayments: dates.map((d) => ({
          loanId: 1,
          date: new Date(d),
          amount: 500,
        })),
        whatIfScenarios: [],
        asOfDate: AS_OF_DATE,
      }).warnings;

    it("names extras dated before the loan's first payment month", () => {
      const warnings = run([baseLoan], ["2022-05-10", "2022-09-10"]);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("Primary Mortgage");
      expect(warnings[0]).toContain("1 extra payment");
    });

    it("names extras dated after a historical loan's end", () => {
      const ended = {
        ...baseLoan,
        isActive: false,
        paidOffDate: new Date("2024-01-01"),
      };
      const warnings = run([ended], ["2023-06-10", "2024-03-10", "2024-04-10"]);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("2 extra payments");
    });

    it("is quiet when every extra lands on a payment", () => {
      expect(run([baseLoan], ["2022-09-10", "2023-02-20"])).toEqual([]);
    });
  });

  describe("monthly rate warning", () => {
    const lowRateLoan = {
      ...baseLoan,
      interestRate: 0.005, // looks like monthly rate instead of annual
    };
    const input: MortgageInput = {
      loans: [lowRateLoan],
      extraPayments: [],
      whatIfScenarios: [],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("warns when interest rate looks like a monthly rate", () => {
      expect(result.warnings.length).toBeGreaterThan(0);
      expect(result.warnings.some((w) => w.includes("monthly rate"))).toBe(
        true,
      );
    });
  });

  describe("what-if scenarios", () => {
    const input: MortgageInput = {
      loans: [baseLoan],
      extraPayments: [],
      whatIfScenarios: [
        { label: "+$200/month", extraMonthlyPrincipal: 200 },
        { label: "+$500/month", extraMonthlyPrincipal: 500 },
      ],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("generates one what-if result per scenario per loan", () => {
      expect(result.whatIfResults).toHaveLength(2);
    });

    it("more extra payment saves more interest", () => {
      const small = result.whatIfResults.find((r) => r.label.includes("$200"))!;
      const large = result.whatIfResults.find((r) => r.label.includes("$500"))!;
      expect(large.interestSaved).toBeGreaterThan(small.interestSaved);
      expect(large.monthsSaved).toBeGreaterThan(small.monthsSaved);
    });

    it("what-if payoff dates are earlier than baseline", () => {
      const baseline = result.loans[0]!;
      for (const wif of result.whatIfResults) {
        expect(wif.payoffDate.getTime()).toBeLessThan(
          baseline.payoffDate.getTime(),
        );
      }
    });

    it("interest saved is positive for all scenarios", () => {
      for (const wif of result.whatIfResults) {
        expect(wif.interestSaved).toBeGreaterThan(0);
      }
    });
  });

  describe("what-if with loanId targeting", () => {
    const loan2 = {
      id: 2,
      name: "Rental Property",
      originalBalance: 200000,
      interestRate: 0.07,
      termMonths: 360,
      startDate: new Date("2023-01-01"),
      monthlyPI: 1330.6,
      isActive: true,
    };

    const input: MortgageInput = {
      loans: [baseLoan, loan2],
      extraPayments: [],
      whatIfScenarios: [
        { label: "Target loan 1", extraMonthlyPrincipal: 200, loanId: 1 },
        { label: "All loans", extraMonthlyPrincipal: 200 },
      ],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("targeted scenario produces one result", () => {
      const targeted = result.whatIfResults.filter((r) =>
        r.label.includes("Target loan 1"),
      );
      expect(targeted).toHaveLength(1);
    });

    it("untargeted scenario produces results for all active loans", () => {
      const untargeted = result.whatIfResults.filter((r) =>
        r.label.includes("All loans"),
      );
      expect(untargeted).toHaveLength(2);
    });
  });

  describe("refinance chain", () => {
    const originalLoan = {
      ...baseLoan,
      id: 1,
      name: "Original 30yr",
      isActive: false,
    };
    const refiLoan = {
      id: 2,
      name: "Refi 15yr",
      originalBalance: 260000,
      interestRate: 0.05,
      termMonths: 180,
      startDate: new Date("2024-01-01"),
      monthlyPI: 2056.41,
      refinancedFromId: 1,
      isActive: true,
    };

    const input: MortgageInput = {
      loans: [originalLoan, refiLoan],
      extraPayments: [],
      whatIfScenarios: [],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("only amortizes active loans", () => {
      expect(result.loans).toHaveLength(1);
      expect(result.loans[0]!.name).toBe("Refi 15yr");
    });

    it("tracks refinance chain in loan history", () => {
      expect(result.loanHistory).toHaveLength(2);
      const original = result.loanHistory.find(
        (l) => l.name === "Original 30yr",
      );
      expect(original?.isActive).toBe(false);
      expect(original?.refinancedInto).toBe("Refi 15yr");
    });

    it("historical loan ends the month before the refi's first payment", () => {
      expect(result.historicalLoans).toHaveLength(1);
      const hist = result.historicalLoans[0]!;
      expect(hist.wasRefinanced).toBe(true);
      expect(hist.paidOffDate?.toISOString().slice(0, 10)).toBe("2023-12-01");
    });

    it("historical loan's last payment is due two months before the refi's first", () => {
      const hist = result.historicalLoans[0]!;
      const lastEntry =
        hist.amortizationSchedule[hist.amortizationSchedule.length - 1]!;
      expect(lastEntry.date.toISOString().slice(0, 10)).toBe("2023-11-01");
    });

    it("historical loan has endedBalance", () => {
      const hist = result.historicalLoans[0]!;
      expect(hist.endedBalance).toBeDefined();
      expect(hist.endedBalance).toBeGreaterThan(0);
    });

    it("historical loan has fullTermStandardInterest", () => {
      const hist = result.historicalLoans[0]!;
      expect(hist.fullTermStandardInterest).toBeDefined();
      expect(hist.fullTermStandardInterest).toBeGreaterThan(0);
    });

    it("historical loan has fullTermStandardRemainingMonths", () => {
      const hist = result.historicalLoans[0]!;
      // Original 30yr loan started 2022-09-01, would pay off ~2052-09-01.
      // asOfDate is well before that, so remaining months should be positive.
      expect(hist.fullTermStandardRemainingMonths).toBeDefined();
      expect(hist.fullTermStandardRemainingMonths).toBeGreaterThan(0);
    });

    it("totalMonthsSaved is positive when refi shortens the term", () => {
      // Original: 30yr. Refi: 15yr (shorter). Active loan started 2024-01-01 and
      // has fewer remaining months than the original 30yr would have. Savings should be > 0.
      expect(result.totalMonthsSaved).toBeGreaterThan(0);
    });

    it("totalMonthsSaved >= monthsSavedByExtras (no extras in this input)", () => {
      // No extra payments in input, so monthsSavedByExtras = 0.
      expect(result.monthsSavedByExtras).toBe(0);
      expect(result.totalMonthsSaved).toBe(result.monthsSavedByRefi);
    });

    it("totalMonthsSaved equals monthsSavedByRefi + monthsSavedByExtras", () => {
      expect(result.totalMonthsSaved).toBe(
        result.monthsSavedByRefi + result.monthsSavedByExtras,
      );
    });
  });

  describe("historical loan with paidOffDate", () => {
    const paidOff = {
      ...baseLoan,
      id: 1,
      name: "Paid Off Loan",
      isActive: false,
      paidOffDate: new Date("2024-06-01"),
    };

    const input: MortgageInput = {
      loans: [paidOff],
      extraPayments: [],
      whatIfScenarios: [],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("uses paidOffDate for truncation", () => {
      expect(result.historicalLoans).toHaveLength(1);
      const hist = result.historicalLoans[0]!;
      expect(hist.paidOffDate).toEqual(paidOff.paidOffDate);
    });

    it("no active loans", () => {
      expect(result.loans).toHaveLength(0);
    });
  });

  describe("original balance with an extra payment in month 1", () => {
    const paidOff = {
      ...baseLoan,
      isActive: false,
      paidOffDate: new Date("2024-06-01"),
    };
    const result = calculateMortgage({
      loans: [paidOff, { ...baseLoan, id: 2 }],
      extraPayments: [
        { loanId: 1, date: paidOff.startDate, amount: 5000 },
        { loanId: 2, date: baseLoan.startDate, amount: 5000 },
      ],
      whatIfScenarios: [],
      asOfDate: AS_OF_DATE,
    });

    it("is the loan's amount, not rebuilt from the first row", () => {
      expect(result.historicalLoans[0]!.originalBalance).toBe(280000);
      expect(result.loans[0]!.originalBalance).toBe(280000);
      expect(result.loans[0]!.monthlyPI).toBe(1770.09);
      expect(result.historicalLoans[0]!.amortizationSchedule[0]!).toMatchObject(
        { extraPayment: 5000 },
      );
    });
  });

  describe("an active loan's Paid Off Date", () => {
    const withPayoff = (paidOffDate: string) =>
      calculateMortgage({
        loans: [{ ...baseLoan, paidOffDate: new Date(paidOffDate) }],
        extraPayments: [],
        whatIfScenarios: [],
        asOfDate: AS_OF_DATE,
      }).loans[0]!;
    const unpaid = calculateMortgage({
      loans: [baseLoan],
      extraPayments: [],
      whatIfScenarios: [],
      asOfDate: AS_OF_DATE,
    }).loans[0]!;

    it("owes nothing once the date has passed, and keeps what the payoff paid", () => {
      const loan = withPayoff("2024-06-15");
      expect(loan.currentBalance).toBe(0);
      expect(loan.payoffPercent).toBe(1);
      expect(loan.paidOffDate).toEqual(new Date("2024-06-15"));
      // The June 1 payment is the last; its balance is what the payoff paid.
      const june = unpaid.amortizationSchedule.find(
        (e) => e.date.getUTCFullYear() === 2024 && e.date.getUTCMonth() === 5,
      )!;
      expect(loan.endedBalance).toBe(june.balance);
      expect(loan.endedBalance).toBeGreaterThan(unpaid.currentBalance);
    });

    it("ends the schedule at the payoff, which counts as months ahead and interest saved", () => {
      const loan = withPayoff("2024-06-15");
      const paid = unpaid.amortizationSchedule.filter(
        (e) => e.date < new Date("2024-06-15"),
      );
      expect(loan.amortizationSchedule).toEqual(paid);
      expect(loan.remainingMonths).toBe(0);
      expect(loan.monthsAheadOfSchedule).toBe(
        unpaid.amortizationSchedule.length - paid.length,
      );
      expect(loan.totalInterestSaved).toBeGreaterThan(
        unpaid.totalInterestSaved,
      );
      expect(loan.payoffDate).toEqual(paid.at(-1)!.date);
    });

    it("drops a live balance once paid off", () => {
      const loan = calculateMortgage({
        loans: [
          {
            ...baseLoan,
            paidOffDate: new Date("2024-06-15"),
            apiBalance: 250000,
            apiBalanceDate: new Date("2025-03-01"),
          },
        ],
        extraPayments: [],
        whatIfScenarios: [],
        asOfDate: AS_OF_DATE,
      }).loans[0]!;
      expect(loan.currentBalance).toBe(0);
      expect(loan.apiBalance).toBeUndefined();
      expect(loan.calculatedBalance).toBeUndefined();
    });

    it("changes nothing before the date", () => {
      expect(withPayoff("2030-01-01")).toEqual(unpaid);
    });

    it("is owed until its Paid Off Date is reached, then ended in the loan history", () => {
      expect(isLoanOwed(unpaid)).toBe(true);
      expect(isLoanOwed(withPayoff("2030-01-01"))).toBe(true);
      expect(isLoanOwed(withPayoff("2024-06-15"))).toBe(false);
      const history = (paidOffDate: string) =>
        calculateMortgage({
          loans: [{ ...baseLoan, paidOffDate: new Date(paidOffDate) }],
          extraPayments: [],
          whatIfScenarios: [],
          asOfDate: AS_OF_DATE,
        }).loanHistory[0]!;
      const ended = history("2024-06-15");
      expect(ended.paidOffDate).toEqual(new Date("2024-06-15"));
      expect(ended.endedBalance).toBe(withPayoff("2024-06-15").endedBalance);
      expect(history("2030-01-01").paidOffDate).toBeUndefined();
      expect(history("2030-01-01").endedBalance).toBeUndefined();
    });
  });

  describe("API balance override", () => {
    const loanWithApi = {
      ...baseLoan,
      apiBalance: 265000,
      apiBalanceDate: new Date("2025-03-01"),
    };
    const input: MortgageInput = {
      loans: [loanWithApi],
      extraPayments: [],
      whatIfScenarios: [],
      asOfDate: new Date(), // current date for API balance to apply
    };
    const result = calculateMortgage(input);

    it("uses API balance as currentBalance", () => {
      expect(result.loans[0]!.apiBalance).toBe(265000);
      expect(result.loans[0]!.currentBalance).toBe(265000);
    });

    it("provides calculatedBalance for comparison", () => {
      expect(result.loans[0]!.calculatedBalance).toBeDefined();
      expect(result.loans[0]!.calculatedBalance).not.toBe(265000);
    });

    it("provides apiBalanceDate", () => {
      expect(result.loans[0]!.apiBalanceDate).toEqual(new Date("2025-03-01"));
    });
  });

  describe("multi-loan support", () => {
    const loan2 = {
      id: 2,
      name: "Rental Property",
      originalBalance: 200000,
      interestRate: 0.07,
      termMonths: 360,
      startDate: new Date("2023-01-01"),
      monthlyPI: 1330.6,
      isActive: true,
    };

    const input: MortgageInput = {
      loans: [baseLoan, loan2],
      extraPayments: [],
      whatIfScenarios: [],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("returns results for both active loans", () => {
      expect(result.loans).toHaveLength(2);
    });

    it("each loan amortized independently", () => {
      const primary = result.loans.find((l) => l.name === "Primary Mortgage")!;
      const rental = result.loans.find((l) => l.name === "Rental Property")!;
      expect(primary.amortizationSchedule.length).toBe(360);
      expect(rental.amortizationSchedule.length).toBe(360);
    });

    it("loan history includes all loans", () => {
      expect(result.loanHistory).toHaveLength(2);
    });
  });

  describe("extra payments for specific loan only", () => {
    const loan2 = {
      id: 2,
      name: "Second Loan",
      originalBalance: 150000,
      interestRate: 0.06,
      termMonths: 360,
      startDate: new Date("2023-01-01"),
      monthlyPI: 899.33,
      isActive: true,
    };

    const input: MortgageInput = {
      loans: [baseLoan, loan2],
      extraPayments: [
        { loanId: 2, date: new Date("2023-06-01"), amount: 10000 },
      ],
      whatIfScenarios: [],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("only the targeted loan benefits from extra payment", () => {
      const primary = result.loans.find((l) => l.loanId === 1)!;
      const second = result.loans.find((l) => l.loanId === 2)!;
      expect(primary.totalInterestSaved).toBe(0);
      expect(second.totalInterestSaved).toBeGreaterThan(0);
    });
  });

  describe("edge case: zero balance loan", () => {
    const zeroBal = {
      ...baseLoan,
      originalBalance: 0,
    };
    const input: MortgageInput = {
      loans: [zeroBal],
      extraPayments: [],
      whatIfScenarios: [],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("returns loan with zero balance and empty schedule", () => {
      const loan = result.loans[0]!;
      expect(loan.currentBalance).toBe(0);
      expect(loan.amortizationSchedule).toHaveLength(0);
    });
  });

  describe("edge case: no active loans", () => {
    const input: MortgageInput = {
      loans: [],
      extraPayments: [],
      whatIfScenarios: [],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("returns empty arrays", () => {
      expect(result.loans).toHaveLength(0);
      expect(result.historicalLoans).toHaveLength(0);
      expect(result.whatIfResults).toHaveLength(0);
      expect(result.warnings).toHaveLength(0);
    });
  });

  describe("edge case: multiple extra payments same month", () => {
    const input: MortgageInput = {
      loans: [baseLoan],
      extraPayments: [
        { loanId: 1, date: new Date("2023-06-15"), amount: 2000 },
        { loanId: 1, date: new Date("2023-06-20"), amount: 3000 },
      ],
      whatIfScenarios: [],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("sums extra payments in the same month", () => {
      const schedule = result.loans[0]!.amortizationSchedule;
      // Find the June 2023 entry (roughly month 10)
      const juneEntry = schedule.find(
        (e) => e.date.getUTCMonth() === 5 && e.date.getUTCFullYear() === 2023,
      );
      expect(juneEntry).toBeDefined();
      expect(juneEntry!.extraPayment).toBeCloseTo(5000, 0);
    });
  });

  describe("what-if with no matching baseline", () => {
    // What-if targeting a non-existent loan ID
    const input: MortgageInput = {
      loans: [baseLoan],
      extraPayments: [],
      whatIfScenarios: [
        { label: "Ghost loan", extraMonthlyPrincipal: 200, loanId: 999 },
      ],
      asOfDate: AS_OF_DATE,
    };
    const result = calculateMortgage(input);

    it("produces no results for non-existent loan target", () => {
      expect(result.whatIfResults).toHaveLength(0);
    });
  });
});

describe("a live balance and the date asked about", () => {
  const loan = {
    id: 1,
    name: "Loan",
    originalBalance: 280000,
    interestRate: 0.065,
    termMonths: 360,
    startDate: new Date("2022-09-01"),
    monthlyPI: 1769.79,
    isActive: true,
    apiBalance: 123456,
    apiBalanceDate: new Date("2026-06-15"),
  };
  const at = (asOfDate: Date, currentDate?: Date) =>
    calculateMortgage({
      loans: [loan],
      extraPayments: [],
      whatIfScenarios: [],
      asOfDate,
      currentDate,
    }).loans[0]!;

  it("applies on and after its own date", () => {
    expect(at(new Date("2026-06-15T12:00:00")).currentBalance).toBe(123456);
    expect(at(new Date("2026-09-01T12:00:00")).currentBalance).toBe(123456);
  });

  it("an earlier date in the same year reads the schedule, so a change isn't $0", () => {
    const before = at(new Date("2026-02-01T12:00:00")).currentBalance;
    expect(before).not.toBe(123456);
  });

  it("a past year asked about today reads the schedule", () => {
    const r = at(new Date("2025-12-31T12:00:00"), new Date("2026-11-01"));
    expect(r.currentBalance).not.toBe(123456);
  });
});
