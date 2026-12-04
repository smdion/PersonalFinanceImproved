/**
 * Answer key, the RMD on Traditional money held as Portfolio money
 * (RET-03; decision D12.7). Worked by hand from the regulations first,
 * never read from `src/`. Invented household only.
 *
 * Citations: IRC 401(a)(9)(C)(v) as amended by SECURE 2.0 § 107 (RMD age
 * 73 for 1951-1959 births); IRC 408(a)(6); Treas. Reg. § 1.408-8, Q&A-9
 * (an owner's IRA RMDs are summed and may be taken from any of their
 * IRAs: the IRS doesn't see Ledgr's parents); Treas. Reg.
 * § 1.401(a)(9)-5(b), (c) and -9(c), Pub 590-B (2025) Table III (75 →
 * 24.6). IRC 63(c), (f) and 151(f) as amended (2026 single standard
 * deduction $16,100, $2,050 more at 65+, the $6,000 senior deduction at
 * MAGI under $75,000): no tax on $15,000 of income.
 *
 * Decision D12.7: the RMD is taken from the Portfolio account itself,
 * taxed as income, and the net reinvested in a Portfolio brokerage (a
 * projected one when there is none), so Portfolio money is never spent.
 * Money never crosses parents: each parent pays its own balance's share.
 */
import { describe, it } from "vitest";
import { cents, runOneYear } from "../../fixtures/answer-key";
import {
  engineHousehold,
  type KeyHousehold,
} from "../../fixtures/answer-key-household";

// Single, born 1951, retired (no job), 0% return, no Social Security,
// spending $10,000. A $246,000 Retirement IRA and a $123,000 Traditional
// IRA held as Portfolio money.
// RMD 2026: (246,000 + 123,000) / 24.6 = 15,000.00. Each parent's share:
// Retirement 246,000 / 24.6 = 10,000.00, Portfolio 123,000 / 24.6 =
// 5,000.00. The Retirement part pays the $10,000 of spending; income
// $15,000 owes no tax, so the draw is exactly 10,000.00.
// Retirement IRA 236,000.00; Portfolio IRA 118,000.00; the Portfolio
// brokerage (projected) 5,000.00.
const household: KeyHousehold = {
  status: "Single",
  people: [{ birthYear: 1951 }],
  traditionalIra: 246_000,
  portfolioTraditionalIra: 123_000,
  spending: 10_000,
  endYear: 2032,
};

function balances2026() {
  const r = runOneYear(engineHousehold(household), 2026);
  const named = (name: string) =>
    r.individualAccountBalances.find((a) => a.name === name)?.balance ?? 0;
  const portfolioBrokerage = r.individualAccountBalances
    .filter(
      (a) => a.category === "brokerage" && a.parentCategory === "Portfolio",
    )
    .reduce((s, a) => s + a.balance, 0);
  return {
    retirementIra: named("A IRA"),
    portfolioIra: named("A Portfolio IRA"),
    portfolioBrokerage,
  };
}

describe("answer key: a Portfolio-parented Traditional account's RMD", () => {
  it("ret/RR10-P1 [RET-03] each parent pays its own share; the Portfolio share lands in a Portfolio brokerage", () => {
    cents(
      balances2026(),
      {
        retirementIra: 236_000,
        portfolioIra: 118_000,
        portfolioBrokerage: 5_000,
      },
      1,
    );
  });

  // The same one-person household: its RMD is the owner's own, as a
  // two-person household's is (IRC 401(a)(9) applies per employee and IRA
  // owner). Owner 1, 75: (246,000 + 123,000) / 24.6 = 15,000.00 on a
  // divisor of 24.6.
  it("ret/RR10-S1 [RET-03] a one-person household's RMD is its owner's own", () => {
    const r = runOneYear(engineHousehold(household), 2026);
    const owner = "rmdByPerson" in r ? r.rmdByPerson?.[0] : undefined;
    cents(
      { amount: owner?.amount ?? 0, divisor: owner?.divisor ?? 0 },
      { amount: 15_000, divisor: 24.6 },
    );
  });
});
