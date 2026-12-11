/**
 * Answer key, household: loan payments, payoff months, the amortization
 * schedule, dated extras, what-ifs, the feed balance and the refinance
 * card (the private answer key, § Household math; rulings in
 * `reviews/2026-11-01/
 * rebuild/household-verdicts.md`, worked cases in `reviews/2026-11-01/
 * specs/household-math.md` § 2). Ids are the spec's own, prefixed
 * `household/`; the bracketed part is the docs/CALCULATIONS.md row.
 *
 * Every figure is worked by hand from the published formula, never read
 * from `src/`:
 * - Level payment `A = P·i / (1 − (1+i)^−n)`, `i = rate / 12`, and
 *   `A = P / n` at 0% (spec S1–S3; 12 CFR 1026.17(c)(3) lets a creditor
 *   treat every month as 1/12 of a year).
 * - Payoff months `N = −ln(1 − P·i/A) / ln(1+i)`, rounded up; `P/A` at 0%;
 *   never when `A ≤ P·i` (S16, S17).
 * - The schedule month by month: interest = balance × i, rounded to the
 *   cent; principal = payment − interest; an extra goes to principal after
 *   the month's interest and is capped at what's left (S6, S11, S12). A
 *   fully amortizing loan's last payment clears it (12 CFR 1026.43(b)(2);
 *   S8). Schedules were iterated in exact decimals, outside the repo.
 * - A what-if adds only to months after its start (S15); a feed balance
 *   wins over the amortized one (S25, DESIGN § Shared State Sources).
 *
 * Inputs: invented loans. A loan's `startDate` is its first payment's
 * date, and schedule row `m` is dated `m − 1` months after it (HH4): with
 * a first payment on 2020-02-01, row 12 is January 2021 and row 61
 * February 2025.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cents } from "../../fixtures/answer-key";
import { calculateMortgage } from "@/lib/pure/debts/mortgage";
import { compareRefinance } from "@/lib/pure/debts/refinance";
import type {
  MortgageExtraPayment,
  MortgageInput,
  MortgageLoanInput,
  MortgageWhatIf,
} from "@/lib/pure/debts/mortgage.types";
import {
  calculateLoanMonthlyPayment,
  loanPayoffMonths,
} from "@/lib/utils/math";

const noon = (day: string) => new Date(`${day}T12:00:00Z`);

/** The household/C1 loan: 200,000 at 6% over 360 months, P&I 1,199.10,
 *  first payment 2020-02-01. */
const C1_LOAN: MortgageLoanInput = {
  id: 1,
  name: "Home",
  originalBalance: 200_000,
  interestRate: 0.06,
  termMonths: 360,
  startDate: noon("2020-02-01"),
  monthlyPI: 1_199.1,
  isActive: true,
};

function mortgage(
  opts: {
    loan?: MortgageLoanInput;
    extras?: { month: number; amount: number }[];
    whatIf?: Omit<MortgageWhatIf, "label">[];
    asOf?: string;
  } = {},
) {
  const loan = opts.loan ?? C1_LOAN;
  // Row m is dated the first payment + (m − 1) months; an extra dated the
  // 15th of that month lands on row m.
  const extraPayments: MortgageExtraPayment[] = (opts.extras ?? []).map((e) => {
    const d = new Date(loan.startDate);
    d.setUTCMonth(d.getUTCMonth() + e.month - 1, 15);
    return { loanId: loan.id, date: d, amount: e.amount };
  });
  const input: MortgageInput = {
    loans: [loan],
    extraPayments,
    whatIfScenarios: (opts.whatIf ?? []).map((w) => ({
      label: "what-if",
      ...w,
    })),
    asOfDate: noon(opts.asOf ?? "2020-06-15"),
  };
  return calculateMortgage(input);
}

const schedule = (r: ReturnType<typeof mortgage>) =>
  r.loans[0]!.amortizationSchedule;
const lastRow = (r: ReturnType<typeof mortgage>) => schedule(r).at(-1)!;

describe("household: loan payment and payoff months", () => {
  it("household/C1 [HH-61] 200,000 at 6% over 360 months: 1,199.10", () => {
    // i = 0.005; A = 200,000 × 0.005 / (1 − 1.005^−360) = 1,199.1011 (S1).
    cents(calculateLoanMonthlyPayment(200_000, 0.06, 30), 1_199.1);
  });

  it("household/C4 [HH-61] 300,000 at 6% over 360: 1,798.65, total interest 347,514.57", () => {
    // A = 300,000 × 0.005 / (1 − 1.005^−360) = 1,798.6516; total interest
    // = A × 360 − P = 647,514.57 − 300,000 = 347,514.57 (sum.money gives
    // 1,798.65 and about 347,515).
    const a = calculateLoanMonthlyPayment(300_000, 0.06, 30);
    cents(
      { payment: a, interest: a * 360 - 300_000 },
      {
        payment: 1_798.65,
        interest: 347_514.57,
      },
    );
  });

  it("household/C5 [HH-61] 300,000 at 6.5% over 360: 1,896.20", () => {
    // i = 0.065 / 12; A = 300,000 × i / (1 − (1+i)^−360) = 1,896.2041.
    cents(calculateLoanMonthlyPayment(300_000, 0.065, 30), 1_896.2);
  });

  it("household/C6 [HH-61] 280,000 at 6.5% over 360: 1,769.79", () => {
    // A = 280,000 × i / (1 − (1+i)^−360) = 1,769.7905, i = 0.065/12. Not
    // 1,770.09, the payment on about 280,047.39.
    cents(calculateLoanMonthlyPayment(280_000, 0.065, 30), 1_769.79);
  });

  it("household/C7 [HH-61] 120,000 at 0% over 360: 333.33, never 0", () => {
    // i = 0, so A = P / n = 120,000 / 360 = 333.33 (S3).
    cents(calculateLoanMonthlyPayment(120_000, 0, 30), 333.33);
  });

  it("household/C8 [HH-61] 200,000 at 6% over 180: 1,687.71", () => {
    // A = 200,000 × 0.005 / (1 − 1.005^−180) = 1,687.7137.
    cents(calculateLoanMonthlyPayment(200_000, 0.06, 15), 1_687.71);
  });

  it("household/C15 [HH-61] 100,000 at 6% paying 500: never pays off", () => {
    // P·i = 100,000 × 0.005 = 500 = A: the interest takes the whole
    // payment and the balance never falls (S17). Ledgr's "never" is null.
    expect(loanPayoffMonths(100_000, 0.06, 500)).toBeNull();
  });

  it("household/C17 [HH-01] 10,000 at 0% paying 300: 34 payments, last 100, no interest", () => {
    // N = 10,000 / 300 = 33.33, rounded up to 34 (S16); 33 × 300 = 9,900,
    // so payment 34 is 100; at 0% no interest at all.
    expect(loanPayoffMonths(10_000, 0, 300)).toBe(34);
    const r = mortgage({
      loan: {
        ...C1_LOAN,
        originalBalance: 10_000,
        interestRate: 0,
        termMonths: 34,
        monthlyPI: 300,
      },
    });
    const last = lastRow(r);
    expect(schedule(r)).toHaveLength(34);
    cents(
      {
        last: last.principal + last.interest,
        interest: r.loans[0]!.totalInterestLife,
      },
      { last: 100, interest: 0 },
    );
  });
});

describe("household: the schedule and dated extras", () => {
  it("household/HH4 [HH-01] the first payment is due on the first payment date: one made by 2020-01-15, last 2049-12-01", () => {
    // C1 with its first payment on 2020-01-01. As of 2020-01-15 that
    // payment is made: interest 200,000 × 0.005 = 1,000.00, principal
    // 1,199.10 − 1,000.00 = 199.10, balance 199,800.90. Payment 360 is due
    // 359 months after the first: 2049-12-01. 359 payments remain.
    const r = mortgage({
      loan: { ...C1_LOAN, startDate: noon("2020-01-01") },
      asOf: "2020-01-15",
    });
    const loan = r.loans[0]!;
    expect(schedule(r)[0]!.date.toISOString().slice(0, 10)).toBe("2020-01-01");
    expect(loan.payoffDate.toISOString().slice(0, 10)).toBe("2049-12-01");
    expect(loan.remainingMonths).toBe(359);
    cents(loan.currentBalance, 199_800.9);
  });

  it("household/HH4-refi [HH-02] a refinance first paid 2024-04-01 ends C1 after its 2024-02-01 payment: 49 payments, 188,976.18 left", () => {
    // Interest is paid in arrears: a refinance closing in February 2024
    // makes its first payment on 2024-04-01, and the payoff covers C1's
    // March payment. C1's payments run 2020-02-01 to 2024-02-01, 49 of
    // them; iterated at cent interest the balance is 188,976.18 and the
    // interest paid 47,732.08. Dates are midnight UTC, as stored dates read.
    const r = calculateMortgage({
      loans: [
        { ...C1_LOAN, startDate: new Date("2020-02-01"), isActive: false },
        {
          ...C1_LOAN,
          id: 2,
          startDate: new Date("2024-04-01"),
          refinancedFromId: 1,
        },
      ],
      extraPayments: [],
      whatIfScenarios: [],
      asOfDate: noon("2025-01-15"),
    });
    const old = r.historicalLoans[0]!;
    expect(old.amortizationSchedule).toHaveLength(49);
    expect(
      old.amortizationSchedule.at(-1)!.date.toISOString().slice(0, 10),
    ).toBe("2024-02-01");
    cents(
      { ended: old.endedBalance!, interest: old.totalInterestPaid },
      { ended: 188_976.18, interest: 47_732.08 },
    );
  });

  describe("household/HH5-paid: C1 paid off on 2025-02-15, as of 2025-06-15", () => {
    // The payoff covers every payment from 2025-02-15 on, so rows 1–61
    // (2020-02-01 to 2025-02-01) are paid. Iterated at cent interest they
    // pay 58,985.34 of the 360-row schedule's 231,677.04: 299 rows ahead
    // and 172,691.70 saved. Active or not, the payoff counts the same.
    const paidOff = (
      isActive: boolean,
      whatIf?: Omit<MortgageWhatIf, "label">[],
    ) =>
      mortgage({
        loan: { ...C1_LOAN, isActive, paidOffDate: noon("2025-02-15") },
        whatIf,
        asOf: "2025-06-15",
      });

    it.each([
      ["active", (r: ReturnType<typeof mortgage>) => r.loans[0]!],
      ["inactive", (r: ReturnType<typeof mortgage>) => r.historicalLoans[0]!],
    ] as const)(
      "household/HH5-paid [HH-02] %s: 61 rows, 58,985.34 interest, 299 months ahead, 172,691.70 saved",
      (state, pick) => {
        const loan = pick(paidOff(state === "active"));
        expect(loan.amortizationSchedule).toHaveLength(61);
        expect(loan.monthsAheadOfSchedule).toBe(299);
        expect(loan.remainingMonths).toBe(0);
        cents(
          { interest: loan.totalInterestLife, saved: loan.totalInterestSaved },
          { interest: 58_985.34, saved: 172_691.7 },
        );
      },
    );

    it("household/HH5-paid-wi [HH-03] a +200 what-if on it saves nothing", () => {
      const w = paidOff(true, [{ extraMonthlyPrincipal: 200 }])
        .whatIfResults[0]!;
      expect(w.monthsSaved).toBe(0);
      cents(w.interestSaved, 0);
    });
  });

  it("household/C11 [HH-01] 150,000 at 5% over 360, +100 a month: 283 months, 34,605.18 saved", () => {
    // A = 150,000 × (0.05/12) / (1 − (1 + 0.05/12)^−360) = 805.2324. With
    // exact interest and +100 a month the loan ends at month 283 (77
    // saved) and saves 34,605.18 (Pearson's worked example, via search:
    // 283 months, about 34,605). Ledgr rounds interest to the cent and
    // pays the rounded 805.23, which iterates to 34,606.23; spec S9 says to
    // compare a 30-year total within 2 dollars across the two conventions.
    const loan = {
      ...C1_LOAN,
      originalBalance: 150_000,
      interestRate: 0.05,
      monthlyPI: 805.23,
    };
    const extras = Array.from({ length: 360 }, (_, k) => ({
      month: k + 1,
      amount: 100,
    }));
    const r = mortgage({ loan, extras });
    expect(schedule(r)).toHaveLength(283);
    expect(r.loans[0]!.monthsAheadOfSchedule).toBe(77);
    cents(r.loans[0]!.totalInterestSaved, 34_605.18, 2);
  });

  it("household/C12 [HH-01] C1 with 10,000 extra at month 12: ends month 318, last 517.98, interest 190,632.68", () => {
    // Cent interest on C1 (A 1,199.10): 10,000 more principal in month 12
    // after that month's interest; iterated, the balance clears in month
    // 318 with interest 2.58 and principal 515.40 (517.98), and the
    // interest over the life is 190,632.68.
    const r = mortgage({ extras: [{ month: 12, amount: 10_000 }] });
    const last = lastRow(r);
    expect(schedule(r)).toHaveLength(318);
    cents(
      {
        last: last.principal + last.interest,
        balance: last.balance,
        interest: r.loans[0]!.totalInterestLife,
      },
      { last: 517.98, balance: 0, interest: 190_632.68 },
    );
  });

  it("household/C9 [HH-01] C1 at A 1,199.10: payment 360 is 1,200.14 and clears the loan", () => {
    // C1 with cent interest at A = 1,199.10: after 359 payments the balance
    // is 1,194.17; month 360's interest is 1,194.17 × 0.005 = 5.97, so a
    // fully amortizing last payment (12 CFR 1026.43(b)(2); S8) is
    // 1,194.17 + 5.97 = 1,200.14 and leaves 0. Total interest over the
    // life is 231,677.04 (the 1.04 a level 360th payment would leave is
    // principal, not interest).
    const r = mortgage();
    const last = lastRow(r);
    expect(schedule(r)).toHaveLength(360);
    cents(
      {
        last: last.principal + last.interest,
        payment: last.payment,
        balance: last.balance,
        interest: r.loans[0]!.totalInterestLife,
      },
      { last: 1_200.14, payment: 1_200.14, balance: 0, interest: 231_677.04 },
    );
  });

  it("household/C27 [HH-01] C1 as of 2060, past its last payment: owes 0", () => {
    // S10: once the last scheduled payment is made, the balance is 0. As of
    // 2060 every one of C1's 360 payments has been made (row 360 is
    // 2050-01), the last one clearing the loan (household/C9).
    cents(mortgage({ asOf: "2060-06-15" }).loans[0]!.currentBalance, 0);
  });

  it("household/C14 [HH-01] a row's payment is what it paid: 1,010 with a capped extra, 100 on the last 0% row", () => {
    // 1,000 at 12% paying 500 with 600 extra in month 1: interest
    // 1,000 × 0.01 = 10, principal 490, the extra capped at 1,000 − 490 =
    // 510 (S12): the month pays 10 + 490 + 510 = 1,010 and leaves 0.
    // 54,000 at 0% paying 175: 308 × 175 = 53,900, so row 309 pays the
    // last 100 (S12).
    const small = mortgage({
      loan: {
        ...C1_LOAN,
        originalBalance: 1_000,
        interestRate: 0.12,
        termMonths: 3,
        monthlyPI: 500,
      },
      extras: [{ month: 1, amount: 600 }],
    });
    const zero = mortgage({
      loan: {
        ...C1_LOAN,
        originalBalance: 54_000,
        interestRate: 0,
        monthlyPI: 175,
      },
    });
    expect(schedule(zero)).toHaveLength(309);
    cents(
      {
        firstPayment: schedule(small)[0]!.payment,
        firstBalance: schedule(small)[0]!.balance,
        zeroLastPayment: lastRow(zero).payment,
      },
      { firstPayment: 1_010, firstBalance: 0, zeroLastPayment: 100 },
    );
  });
});

describe("household: what-ifs", () => {
  it("household/C13 [HH-03] C1 with a what-if +200 from month 61: ends month 280, interest 178,814.49", () => {
    // As of 2025-01-15 (row 60, January 2025, already paid), so the
    // what-if's first month is row 61 (S15). Cent interest, A 1,199.10,
    // +200 principal each month from 61: iterated, the loan clears in
    // month 280, 80 months before the 360 of S8, with interest
    // 178,814.49. The verdicts didn't run it ("confirm on first run"):
    // confirmed on this base.
    const r = mortgage({
      asOf: "2025-01-15",
      whatIf: [{ extraMonthlyPrincipal: 200 }],
    });
    const w = r.whatIfResults[0]!;
    expect(w.monthsSaved).toBe(80);
    cents(w.totalInterest, 178_814.49);
  });

  it("household/C12-wi [HH-03] C1 with a what-if one-time 10,000 as of 2020-12-15: saves 41,044.36 and 42 months", () => {
    // C12's 10,000 entered as a what-if one-time payment as of 2020-12-15:
    // it lands in the first month after the as-of date, January 2021,
    // row 12, which is household/C12 exactly. Saved against the plain C1
    // schedule: 231,677.04 − 190,632.68 = 41,044.36 of interest and
    // 360 − 318 = 42 months.
    const w = mortgage({
      asOf: "2020-12-15",
      whatIf: [{ extraMonthlyPrincipal: 0, extraOneTimePayment: 10_000 }],
    }).whatIfResults[0]!;
    expect(w.monthsSaved).toBe(42);
    cents(w.interestSaved, 41_044.36);
  });

  it("household/C12-wi-new [HH-03] a new C1, first paid 2021-03-01, as of 2021-01-10: the one-time 10,000 lands on payment 1", () => {
    // February 2021, the month after the as-of date, has no payment yet, so
    // the what-if starts at the first payment's month, row 1. Cent
    // interest, A 1,199.10: row 1 pays 1,000.00 interest and 199.10 + the
    // 10,000 principal; iterated, the loan clears in month 316 with
    // interest 188,052.58. Saved against the plain 360 months and
    // 231,677.04: 44 months and 43,624.46.
    const w = mortgage({
      loan: { ...C1_LOAN, startDate: noon("2021-03-01") },
      asOf: "2021-01-10",
      whatIf: [{ extraMonthlyPrincipal: 0, extraOneTimePayment: 10_000 }],
    }).whatIfResults[0]!;
    expect(w.monthsSaved).toBe(44);
    cents(w.interestSaved, 43_624.46);
  });

  describe("household/G7: a what-if's first month doesn't depend on the server's time zone", () => {
    // RULES § Time Resolution: dates resolve explicitly, not by the server
    // zone. vitest pins TZ=UTC; each run sets the zone and restores it.
    const savedTz = process.env.TZ;
    afterEach(() => {
      process.env.TZ = savedTz;
    });
    const totalInterestIn = (tz: string) => {
      process.env.TZ = tz;
      try {
        return mortgage({
          asOf: "2020-12-15",
          whatIf: [{ extraMonthlyPrincipal: 200 }],
        }).whatIfResults[0]!.totalInterest;
      } finally {
        process.env.TZ = savedTz;
      }
    };
    it("household/G7 [HH-03] C1 +200 from the next month: total interest 157,282.42 in any zone", () => {
      // As of 2020-12-15 12:00 UTC the first extra lands in January 2021
      // (row 12): cent interest, iterated, total interest 157,282.42.
      cents(
        {
          utc: totalInterestIn("UTC"),
          tokyo: totalInterestIn("Asia/Tokyo"),
        },
        { utc: 157_282.42, tokyo: 157_282.42 },
      );
    });
  });
});

describe("household: the feed balance", () => {
  it("household/C26 [HH-05] a feed of 185,000 over the amortized balance: 185,000", () => {
    // As of 2025-01-15, after 60 payments. The amortized balance by the
    // closed form (S7) is 186,108.71; the cent schedule at A 1,199.10
    // gives 186,108.80. The feed, dated the as-of day, wins (S25).
    const r = mortgage({
      asOf: "2025-01-15",
      loan: {
        ...C1_LOAN,
        apiBalance: 185_000,
        apiBalanceDate: noon("2025-01-15"),
      },
    });
    cents(
      {
        current: r.loans[0]!.currentBalance,
        amortized: r.loans[0]!.calculatedBalance!,
      },
      { current: 185_000, amortized: 186_108.8 },
    );
  });
});

describe("household: the refinance card", () => {
  // C1 after 60 payments: the closed-form balance is 186,108.71 (S7). Kept,
  // its interest left is 231,676.38 − 58,054.78 = 173,621.60 (C19's exact-
  // interest totals). Its own P&I is 1,199.10.
  const refinance = (annualRate: number, termYears: number, costs = 4_000) =>
    compareRefinance({
      balance: 186_108.71,
      monthlyPI: 1_199.1,
      remainingInterest: 173_621.6,
      annualRate,
      termYears,
      closingCosts: costs,
    });

  it("household/C18 [HH-04] C1 refinanced to 4.5% over 25 years: 1,034.45, saves 164.65 a month", () => {
    // i = 0.045/12; A = 186,108.71 × i / (1 − (1+i)^−300) = 1,034.4527;
    // 1,199.10 − 1,034.45 = 164.65. New interest A × 300 − P = 124,227.09.
    const r = refinance(0.045, 25);
    cents(
      {
        payment: r.newMonthly,
        saved: r.monthlySavings,
        interest: r.newTotalInterest,
      },
      { payment: 1_034.45, saved: 164.65, interest: 124_227.09 },
    );
  });

  it("household/C20 [HH-04] C18 with 4,000 closing costs: break-even in 25 months, 45,394.51 saved", () => {
    // 4,000 / 164.6473 = 24.29 months, so the 25th payment repays them.
    // Net: 173,621.60 − 124,227.09 − 4,000 = 45,394.51.
    const r = refinance(0.045, 25);
    expect(r.breakEvenMonths).toBe(25);
    cents(r.netSavings, 45_394.51);
  });

  it("household/C21 [HH-04] C18 over 30 years: 942.99, break-even in 16 months", () => {
    // A = 186,108.71 × i / (1 − (1+i)^−360) = 942.9855; 4,000 / 256.1145
    // = 15.62 months, so 16.
    const r = refinance(0.045, 30);
    expect(r.breakEvenMonths).toBe(16);
    cents(r.newMonthly, 942.99);
  });

  it("household/C18-0 [HH-04] C18 at 0% over 25 years: 620.36 a month and no interest, never 0", () => {
    // i = 0, so A = P / n = 186,108.71 / 300 = 620.3624 (S3).
    const r = refinance(0, 25);
    cents(
      { payment: r.newMonthly, interest: r.newTotalInterest },
      { payment: 620.36, interest: 0 },
    );
  });
});
