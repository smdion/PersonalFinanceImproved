/**
 * Answer key, retirement: early-withdrawal additional tax, Rule of 55, the
 * 59½ and HSA 65 gates, and Roth ordering (`.scratch/docs/drafts/
 * answer-key.md` § Retirement rules; rulings in `reviews/2026-11-01/
 * rebuild/retirement-verdicts.md`, rules and worked cases in
 * `reviews/2026-11-01/specs/retirement-rules.md` § 7 and § 14.5). Ids are
 * the spec's own, prefixed `ret/` (the same letters repeat in other
 * areas); the bracketed part is the docs/CALCULATIONS.md row.
 *
 * Every figure is worked by hand from the rule, never read from `src/`:
 * IRC 72(t)(1) (10% of the part included in income), 72(t)(2)(A)(i) (59½),
 * 72(t)(2)(A)(v) and Pub 575 (2025) p.28 (Rule of 55: separation in or
 * after the year of 55), 72(t)(3)(A) (not for an IRA); IRC 223(f)(2),
 * (f)(4) and Pub 969 (2025) p.10 (HSA: income, plus 20% before 65); IRC
 * 408A(d)(3)(F), (d)(4)(B), Treas. Reg. 1.408A-6 A-5, A-8 and Pub 590-B
 * (2025) pp.33-36 (Roth ordering: regular contributions, then conversions
 * first in first out, then earnings; each conversion's 5-year clock);
 * Pub 590-B p.25 and Reg. 1.408-8(c)(3) (a spouse who treats an
 * inherited IRA as their own takes on the age test).
 *
 * The chain under test is the engine's: `computeWithdrawalEligibility`
 * (which dollars of an account are penalty-free this year) feeding
 * `computeEarlyWithdrawalPenalty` (the additional tax on what was drawn
 * beyond them); for a Roth IRA, `drawFromBasis` feeding
 * `splitRothWithdrawalForTax` gives the part that is income. A plan year
 * judges age as `year − birthYear` (spec PEN-3: a year model, until v0.11
 * "59½ tested by year"), so a case's date only enters through its year.
 *
 * Not written here (one header for the closed cases of the bulk group,
 * v0.11 Retirement rules "Answer key, retirement bulk group"):
 * - E9, E10, E11 (72(t) series): closed, decision E3 discloses 72(t) and
 *   doesn't model it.
 * - E12 (SIMPLE 25% in the first two years; Ledgr has no SIMPLE type),
 *   P7, P8 (QCD deduction offset): closed, disclosed only, v0.12
 *   Retirement rules "Disclose always".
 * - E22, E23 (an HSA draw for medical costs, an HSA owner who is
 *   disabled): closed by decision, every HSA draw is projected as
 *   non-medical (RET-23).
 * Blocked with an item that unblocks them: the `it.todo`s at the end.
 */
import { describe, expect, it } from "vitest";
import { cents, xfail } from "../../fixtures/answer-key";
import {
  computeWithdrawalEligibility,
  type EligibilityAccountInput,
} from "@/lib/pure/accounts/eligibility";
import { computeEarlyWithdrawalPenalty } from "@/lib/pure/accounts/early-withdrawal-penalty";
import { storedRowLayers } from "../../fixtures/stored-roth-layers";
import {
  isRuleOf55Eligible,
  resolveSeparationYear,
} from "@/lib/pure/accounts/separation-year";
import {
  applyBasisDraw,
  drawFromBasis,
  initRothBasisState,
  type RothBasisState,
} from "@/lib/pure/accounts/roth-basis-tracking";
import { debitConvertedParts } from "@/lib/pure/engine/individual-accounts/conversion";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import { makeIndividualAccount } from "../fixtures/engine-fixtures";
import { splitRothWithdrawalForTax } from "@/lib/pure/tax/roth-distribution-tax";
import { getAccountTypeConfig } from "@/lib/config/account-types";
import { earlyAccessInputs } from "@/server/services/tax/early-access-inputs";
import { computeTaxBucketAnalysis } from "@/lib/pure/accounts/tax-buckets/tax-bucket-analysis";
import {
  computeTaxBucketBreakdown,
  type TaxBucketSnapshotAccount,
} from "@/lib/pure/accounts/tax-buckets/tax-buckets";
import type {
  IndividualAccountInput,
  RuleOf55Status,
} from "@/lib/pure/accounts/account-balances.types";

// ---------------------------------------------------------------------------
// Inputs: one invented owner, one account, one plan year
// ---------------------------------------------------------------------------

const indKey = (a: {
  name: string;
  category: string;
  taxType: string;
  ownerPersonId?: number;
}) => `${a.name}|${a.category}|${a.taxType}|${a.ownerPersonId ?? "joint"}`;

/** A balance far above any draw below, so the draw never empties the
 *  account (the penalty is on what's drawn, not on what's left). */
const BIG_BALANCE = 1_000_000;

/** One account's year: the additional tax on `take`, and the dollars of
 *  the account that were penalty-free. */
function yearDraw(opts: {
  account: EligibilityAccountInput;
  year: number;
  take: number;
  balance?: number;
  basis?: RothBasisState;
}): { penalty: number; penaltyFree: number } {
  const key = indKey(opts.account);
  const exposure = computeWithdrawalEligibility({
    year: opts.year,
    indAccounts: [opts.account],
    indBalance: new Map([[key, opts.balance ?? BIG_BALANCE]]),
    indKey,
    indBasis: new Map(opts.basis ? [[key, opts.basis]] : []),
  });
  const priced = computeEarlyWithdrawalPenalty({
    exposure,
    withdrawnByKey: new Map([[key, opts.take]]),
  });
  return {
    penalty: priced.penaltyCost,
    penaltyFree: exposure.byKey.get(key)!.penaltyFreeAmount,
  };
}

const owned = (
  category: EligibilityAccountInput["category"],
  taxType: string,
  birthYear: number,
  extra: Partial<EligibilityAccountInput> = {},
): EligibilityAccountInput => ({
  name: `${category} ${taxType}`,
  category,
  taxType,
  ownerPersonId: 1,
  ownerBirth: { year: birthYear, month: 1 },
  ...extra,
});

/** A Traditional IRA draw: no basis (Ledgr has no IRA basis input), so
 *  the whole draw is income and the additional tax is 10% of it. */
const iraPenalty = (
  birthYear: number,
  year: number,
  take: number,
  birthMonth = 1,
) =>
  yearDraw({
    account: owned("ira", "preTax", birthYear, {
      ownerBirth: { year: birthYear, month: birthMonth },
    }),
    year,
    take,
  }).penalty;

/** A Traditional 401(k) whose owner left the plan's employer in
 *  `separatedOn` (a job end date already past by the draw). */
function plan401k(birthYear: number, separatedOn: string, drawOn: string) {
  const separation = resolveSeparationYear({
    explicitSeparationYear: null,
    linkedJobs: [{ endDate: new Date(separatedOn), isSpeculative: false }],
    currentDate: new Date(drawOn),
  });
  const ruleOf55: RuleOf55Status = {
    eligible: isRuleOf55Eligible(separation.year!, birthYear),
    separationYear: separation.year,
    source: separation.source,
    knownFutureSeparationYear: null,
  };
  return owned("401k", "preTax", birthYear, { ruleOf55 });
}

/** A Roth IRA year: what part of `take` is income, and its additional
 *  tax. The balance is the three layers and nothing else. */
function rothYear(opts: {
  birthYear: number;
  /** 1–12; January unless the case gives one. */
  birthMonth?: number;
  year: number;
  regular: number;
  conversions: number;
  latestConversionYear: number | null;
  /** The conversions one by one, oldest first, when there is more than one. */
  conversionLayers?: { year: number; amount: number }[];
  earnings?: number;
  take: number;
}): { income: number; penalty: number } {
  const balance = opts.regular + opts.conversions + (opts.earnings ?? 0);
  const basis: RothBasisState = {
    contributionBasis: opts.regular,
    conversionLayers:
      opts.conversionLayers ??
      storedRowLayers({
        year: opts.year,
        conversionBasis: opts.conversions,
        latestConversionYear: opts.latestConversionYear,
      }),
    sourceYear: opts.year,
    isSeeded: false,
    stale: false,
  };
  const account = owned("ira", "taxFree", opts.birthYear, {
    ownerBirth: { year: opts.birthYear, month: opts.birthMonth ?? 1 },
  });
  const key = indKey(account);
  const { penalty } = yearDraw({
    account,
    year: opts.year,
    take: opts.take,
    balance,
    basis,
  });
  const draw = drawFromBasis({
    state: basis,
    orderingRule: getAccountTypeConfig("ira").rothOrderingRules!,
    balanceBeforeWithdrawal: balance,
    withdrawal: opts.take,
  });
  const split = splitRothWithdrawalForTax({
    accounts: [{ indKey: key, ownerBirth: account.ownerBirth }],
    draws: new Map([[key, draw]]),
    year: opts.year,
  });
  return { income: split.taxableGrowth, penalty };
}

const NO_DATED_DRAW =
  'v0.11.1 RR8 "Clocks: 59½ by date" judges 59½ by month over evenly spread draws; a single dated draw has no date in a plan year';
const SKEPTIC_CONFIRMED =
  'v0.11 Retirement rules "Retirement rules the skeptic confirmed"';

// ---------------------------------------------------------------------------
// A. The 10% and the 59½ gate (IRC 72(t)(1), (t)(2)(A)(i))
// ---------------------------------------------------------------------------

describe("answer key: the 10% additional tax and 59½", () => {
  it("ret/P9 [RET-18] Tom, 35, 3,000 from an IRA, no basis: 300 (Pub 590-B p.29)", () => {
    // Born 1990, 2025: 35. All 3,000 is income (no basis), no exception:
    // 10% × 3,000 = 300 (IRC 72(t)(1)).
    cents(iraPenalty(1990, 2025, 3_000), 300);
  });

  // E1/E2: DOB 1967-05-10 reaches 59½ on 2026-11-10 (six months after the
  // 59th birthday; the day itself is UNSOURCED-1 in the spec). A plan year
  // spreads its draws evenly over its months and charges those before
  // 59½, the 59½ month included (its day isn't read): 2026's
  // January–November, 11/12.
  describe("ret/E1 [RET-19]", () => {
    // 2026-11-09 is before 59½: 10% × 20,000 = 2,000. The year's draws
    // are spread, so the one dated draw reads 11/12 × 2,000 = 1,833.33.
    xfail({
      id: "ret/E1 [RET-19]",
      todo: NO_DATED_DRAW,
      run: () => iraPenalty(1967, 2026, 20_000, 5),
      expected: 2_000,
      today: 1_833.33,
    });
  });

  it("ret/E1:60 [RET-19] same IRA owner the next year, at 60: 0 (RT49)", () => {
    // 2027: 59½ was reached in 2026, so no month of 2027 is before it: 0.
    cents(iraPenalty(1967, 2027, 20_000, 5), 0);
  });

  describe("ret/E2 [RET-19]", () => {
    // Same IRA, drawn on 2026-11-10, the day of 59½: exempt, 0 (IRC
    // 72(t)(2)(A)(i), "on or after the date"). Spread over 2026, the year's
    // draws are 11/12 before 59½: 1,833.33.
    xfail({
      id: "ret/E2 [RET-19]",
      todo: NO_DATED_DRAW,
      run: () => iraPenalty(1967, 2026, 20_000, 5),
      expected: 0,
      today: 1_833.33,
    });
  });

  it("ret/E1:spread [RET-19] E1's owner, IRA 20,000 drawn evenly over 2026: 1,833.33", () => {
    // 59½ in November 2026: January–November before it, the month
    // included (its day isn't read). 10% × 20,000 × 11/12 = 1,833.33 (IRC
    // 72(t)(1), (t)(2)(A)(i)).
    cents(iraPenalty(1967, 2026, 20_000, 5), 1_833.33);
  });

  it("ret/E1:august [RET-19] born August 1967, IRA 20,000 drawn evenly over 2027: 333.33", () => {
    // 59½ in February 2027, the year of 60: January and February before
    // it. 10% × 20,000 × 2/12 = 333.33.
    cents(iraPenalty(1967, 2027, 20_000, 8), 333.33);
  });

  it("ret/E1:august59 [RET-19] born August 1967, the year of 59: all 2,000", () => {
    // 59½ isn't reached in 2026: every month is before it.
    cents(iraPenalty(1967, 2026, 20_000, 8), 2_000);
  });

  it("ret/D7 [RET-19] spouse, 55, treats an inherited IRA as own, takes 10,000: 1,000", () => {
    // Treating it as her own makes it her IRA, under her own age test
    // (Pub 590-B p.25; Reg. 1.408-8(c)(3); spec PEN-17): 55 in 2026 (born
    // 1971), no death exception: 10% × 10,000 = 1,000.
    cents(iraPenalty(1971, 2026, 10_000), 1_000);
  });
});

// ---------------------------------------------------------------------------
// B. Rule of 55 (IRC 72(t)(2)(A)(v), (t)(3)(A); Pub 575 p.28)
// ---------------------------------------------------------------------------

describe("answer key: Rule of 55", () => {
  it("ret/P13 [RET-20] George left at 49, draws in the year he is 55: no Rule of 55 (Pub 575 p.28)", () => {
    // Born 1970, separated 2019 (49): the separation is before the year of
    // 55, so the exception never applies (PEN-4), whatever his age when he
    // draws. 2025 (55): the 401(k) has no penalty-free dollars.
    expect(isRuleOf55Eligible(2019, 1970)).toBe(false);
    const george = plan401k(1970, "2019-06-30", "2025-06-01");
    expect(
      yearDraw({ account: george, year: 2025, take: 10_000 }).penaltyFree,
    ).toBe(0);
  });

  it("ret/E4 [RET-20] born 1971-12-15, separates March 2026, 401(k) 50,000 in April: 0", () => {
    // 2026 is the year he turns 55 (December 15); separation in that year
    // qualifies even though he is 54 on the day (PEN-4; the "age 54" test
    // would charge 5,000).
    cents(
      yearDraw({
        account: plan401k(1971, "2026-03-31", "2026-04-15"),
        year: 2026,
        take: 50_000,
      }).penalty,
      0,
    );
  });

  it("ret/E5 [RET-20] same, separated December 2025: 5,000", () => {
    // 2025 is the year of 54: too early, permanently (PEN-4). 10% × 50,000.
    cents(
      yearDraw({
        account: plan401k(1971, "2025-12-15", "2026-04-15"),
        year: 2026,
        take: 50_000,
      }).penalty,
      5_000,
    );
  });

  it("ret/E6 [RET-20] E4's 401(k) rolled to an IRA first: 5,000", () => {
    // Rule of 55 is for qualified plans only (IRC 72(t)(3)(A); PEN-5): the
    // same 50,000 from an IRA at 55 is charged 10% = 5,000.
    cents(iraPenalty(1971, 2026, 50_000), 5_000);
  });

  it("ret/E8 [RET-20] separates at 50, not public safety: 10%", () => {
    // Born 1976, separated 2026 (50): under 55 and no public-safety
    // exception (72(t)(10) needs a qualified public safety employee; PEN-7):
    // 10% × 10,000 = 1,000.
    cents(
      yearDraw({
        account: plan401k(1976, "2026-02-27", "2026-06-01"),
        year: 2026,
        take: 10_000,
      }).penalty,
      1_000,
    );
  });
});

// ---------------------------------------------------------------------------
// C. HSA at 64 and 65 (IRC 223(f)(2), (f)(4)(C); Pub 969 p.10; audit RT54)
// ---------------------------------------------------------------------------

describe("answer key: HSA non-medical draws at 64 and 65", () => {
  // Every HSA draw is projected as non-medical (RET-23): income at any age
  // (223(f)(2)), plus 20% before 65 (223(f)(4)(A), (C)). Only the
  // additional tax is asserted: no function returns the HSA draw's income
  // on its own (the engine taxes it through the distribution tax rates).
  it("ret/E20 [RET-22] HSA, 64, 10,000 non-medical: 2,000", () => {
    // Born 1962, 2026: 64 < 65. 20% × 10,000 = 2,000.
    cents(
      yearDraw({ account: owned("hsa", "hsa", 1962), year: 2026, take: 10_000 })
        .penalty,
      2_000,
    );
  });

  it("ret/E21 [RET-22] HSA in the year of 65: 2,000 (the year counts as before 65)", () => {
    // Born 1961, 2026: the year of 65. A draw after the birthday owes no
    // additional tax (223(f)(4)(C)), but the plan year can't see the date,
    // so it counts the whole year as before 65, the cautious side
    // (docs/CALCULATIONS.md RET-22): 20% × 10,000 = 2,000.
    cents(
      yearDraw({ account: owned("hsa", "hsa", 1961), year: 2026, take: 10_000 })
        .penalty,
      2_000,
    );
  });

  it("ret/E21:66 [RET-22] HSA the year after 65: 0", () => {
    // Born 1960, 2026: 66, 65 reached before the year began: no
    // additional tax. With E21 this pins the year the gate opens.
    cents(
      yearDraw({ account: owned("hsa", "hsa", 1960), year: 2026, take: 10_000 })
        .penalty,
      0,
    );
  });
});

// ---------------------------------------------------------------------------
// D. Roth IRA ordering and clocks (IRC 408A(d)(3)(F), (d)(4)(B);
//    Reg. 1.408A-6 A-5, A-8; Pub 590-B pp.33-36)
// ---------------------------------------------------------------------------

describe("answer key: Roth ordering and the conversion clocks", () => {
  // Order out (ROTH-1): regular contributions (never income, never
  // charged), then conversions first in first out (not income; charged 10%
  // within their 5 years under 59½, ROTH-7), then earnings (income and 10%
  // unless qualified or excepted, ROTH-10). A conversion's clock starts on
  // January 1 of its year and runs 5 taxable years (ROTH-6): a 2022
  // conversion is clear from January 1, 2027.
  it("ret/P10 [RET-21] Amelia, 60, takes 7,000: income 0 (Pub 590-B p.36)", () => {
    // 2025, born 1965. 5,000 regular, then 2,000 of the 2021 conversion
    // (80,000, of which 60,000 was taxed): no earnings reached, so no
    // income; over 59½, so no additional tax (ROTH-8).
    cents(
      rothYear({
        birthYear: 1965,
        year: 2025,
        regular: 5_000,
        conversions: 80_000,
        latestConversionYear: 2021,
        take: 7_000,
      }),
      { income: 0, penalty: 0 },
    );
  });

  it("ret/E13 [RET-21] 52, 2022 conversion in its clock: income 0, additional tax 1,500", () => {
    // 2026, born 1974. Regular 5,000; 2022 conversion 30,000, all taxed;
    // takes 20,000: 5,000 regular, then 15,000 of the conversion, still in
    // its clock (to 12/31/2026). Income 0; 10% × 15,000 = 1,500.
    cents(
      rothYear({
        birthYear: 1974,
        year: 2026,
        regular: 5_000,
        conversions: 30_000,
        latestConversionYear: 2022,
        take: 20_000,
      }),
      { income: 0, penalty: 1_500 },
    );
  });

  it("ret/E14 [RET-21] E13 a year later, clock over: 0", () => {
    // 2027 (53): the 2022 clock ended 12/31/2026. Income 0, no charge.
    cents(
      rothYear({
        birthYear: 1974,
        year: 2027,
        regular: 5_000,
        conversions: 30_000,
        latestConversionYear: 2022,
        take: 20_000,
      }),
      { income: 0, penalty: 0 },
    );
  });

  it("ret/E15 [RET-21] E13 at 60: 0", () => {
    // Born 1966, 2026: 60 ≥ 59½, so the conversion charge is gone
    // whatever the clock (ROTH-8). Income 0.
    cents(
      rothYear({
        birthYear: 1966,
        year: 2026,
        regular: 5_000,
        conversions: 30_000,
        latestConversionYear: 2022,
        take: 20_000,
      }),
      { income: 0, penalty: 0 },
    );
  });

  it("ret/E15:spread [RET-21] E13's Roth with earnings, owner reaching 59½ in November 2026: income 2,750, additional tax 3,025", () => {
    // Born May 1967: 59½ in November 2026, so 11/12 of the year's draws
    // come before it (the month included: its day isn't read). Regular
    // 5,000; 2022 conversion 30,000 (in its clock to 12/31/2026); earnings
    // 3,000; takes 38,000. The conversion and earnings are charged on their
    // 11/12: 10% × 33,000 × 11/12 = 3,025. Earnings drawn before 59½ are
    // not a qualified distribution (IRC 408A(d)(2)(A)(i)): 3,000 × 11/12 =
    // 2,750 is income.
    cents(
      rothYear({
        birthYear: 1967,
        birthMonth: 5,
        year: 2026,
        regular: 5_000,
        conversions: 30_000,
        latestConversionYear: 2022,
        earnings: 3_000,
        take: 38_000,
      }),
      { income: 2_750, penalty: 3_025 },
    );
  });

  it("ret/E17 [RET-21] 52, ordering reaches earnings: income 3,000, additional tax 1,300", () => {
    // 2026, born 1974. Regular 5,000; 2024 conversion 10,000; earnings
    // 3,000; takes all 18,000: 5,000 free; 10,000 conversion in its clock,
    // charged; 3,000 earnings, income and charged. 10% × 13,000 = 1,300.
    cents(
      rothYear({
        birthYear: 1974,
        year: 2026,
        regular: 5_000,
        conversions: 10_000,
        latestConversionYear: 2024,
        earnings: 3_000,
        take: 18_000,
      }),
      { income: 3_000, penalty: 1_300 },
    );
  });

  it("ret/E24 [RET-21] Ishmael, 85,500 from a Roth in 2025: 0 by statute (Pub 590-B p.36 prints 1,000)", () => {
    // Regular 55,500; 2005 conversion 10,000; 2016 rollover from a plan
    // 20,000; first home 10,000. 85,500 = 55,500 + 30,000: no earnings, so
    // no income. Each conversion's clock (408A(d)(3)(F)(i)(II)) is long
    // over: 2005's ended 2009, 2016's 12/31/2020 (Form 5329 instructions
    // 2025: "converted or rolled over ... in 2021 through 2025"). So 0.
    // The Pub's worksheet charges 20,000 less the 10,000 first-home
    // exception, 1,000: its window ("2015 through 2025") didn't move with
    // the year (verdict question 4, DOC-2). Born 1975 (50 in 2025).
    cents(
      rothYear({
        birthYear: 1975,
        year: 2025,
        regular: 55_500,
        conversions: 30_000,
        latestConversionYear: 2016,
        take: 85_500,
      }),
      { income: 0, penalty: 0 },
    );
  });

  describe("ret/E18 [RET-21]", () => {
    // 62 in 2026 (born 1964); first Roth 2024, so the five-year qualifying
    // clock (ROTH-4: 5 taxable years from January 1 of the first Roth
    // year) runs to 12/31/2028. Regular 7,000, earnings 3,000, takes all
    // 10,000: 7,000 free; 3,000 earnings in a non-qualified distribution
    // are income (ROTH-10), but 59½ is met, so no additional tax. Today
    // `isQualifiedRothOwner` reads age alone: income 0 (verdict K-F).
    xfail({
      id: "ret/E18 [RET-21]",
      todo: `${SKEPTIC_CONFIRMED} (verdict K-F: no five-year qualifying clock)`,
      run: () =>
        rothYear({
          birthYear: 1964,
          year: 2026,
          regular: 7_000,
          conversions: 0,
          latestConversionYear: null,
          earnings: 3_000,
          take: 10_000,
        }),
      expected: { income: 3_000, penalty: 0 },
      today: { income: 0, penalty: 0 },
    });
  });

  it("ret/E19 [RET-21] 52, conversions in 2022 and 2025, takes 15,000: additional tax 500", () => {
    // 52 in 2027 (born 1975). Conversions 10,000 in 2022 and 10,000 in
    // 2025, regular 0, takes 15,000. First in first out (ROTH-1): the
    // 2022 10,000 (clear from 1/1/2027) is free, then 5,000 of 2025's (in
    // its clock to 12/31/2029): 10% × 5,000 = 500. One clock from the
    // latest conversion (verdict K-E) charged all 15,000: 1,500.
    cents(
      rothYear({
        birthYear: 1975,
        year: 2027,
        regular: 0,
        conversions: 20_000,
        latestConversionYear: 2025,
        conversionLayers: [
          { year: 2022, amount: 10_000 },
          { year: 2025, amount: 10_000 },
        ],
        take: 15_000,
      }),
      { income: 0, penalty: 500 },
    );
  });

  describe("ret/J33 [RET-21]", () => {
    // ret/E19's household, with its two conversions stored instead of
    // typed: one Roth basis row a year, 2022-2027 (2027 is the current
    // one), conversion basis 10,000 from 2022 and 20,000 from 2025, the
    // latest conversion year 2022 then 2025. Each year's growth in the
    // stored figure is that year's conversion: 10,000 in 2022 and
    // 20,000 − 10,000 = 10,000 in 2025, so the read gives E19's two layers
    // and the same additional tax, 10% × 5,000 = 500 (IRC 408A(d)(3)(F):
    // each conversion's own five-year clock). A read of the current row
    // alone gives one 20,000 layer dated 2025, all in its clock: 1,500.
    const stored = (year: number, conversionBasis: number) => ({
      id: year,
      performanceAccountId: 7,
      ownerPersonId: 1,
      year,
      contributionBasis: "0",
      conversionBasis: String(conversionBasis),
      latestConversionYear: year < 2025 ? 2022 : 2025,
      isFinalized: year < 2027,
      isSeeded: false,
      updatedAt: new Date("2027-03-01T12:00:00Z"),
    });
    const storedLayers = () => {
      const people = [{ id: 1, name: "Sam", birthYear: 1975 }];
      const account: TaxBucketSnapshotAccount = {
        portfolioAccountId: 1,
        institution: "Vanguard",
        taxType: "taxFree",
        accountType: "ira",
        subType: null,
        label: null,
        parentCategory: "Retirement",
        amount: 20_000,
        ownerPersonId: 1,
        performanceAccountId: 7,
        displayName: null,
        accountLabel: "Sam Roth IRA",
      };
      const [entry] = computeTaxBucketAnalysis({
        breakdown: computeTaxBucketBreakdown(
          { accounts: [account] },
          people,
          [],
        ),
        ...earlyAccessInputs({
          jobs: [],
          jobLinkRows: [],
          accountBasisRows: [
            stored(2022, 10_000),
            stored(2023, 10_000),
            stored(2024, 10_000),
            stored(2025, 20_000),
            stored(2026, 20_000),
            stored(2027, 20_000),
          ],
          perfAccounts: [
            {
              id: 7,
              accountType: "ira",
              ownerPersonId: 1,
              isActive: true,
              separationDate: null,
              accountLabel: "Sam Roth IRA",
              displayName: null,
              institution: "Vanguard",
            },
          ],
        }),
        people,
        currentDate: new Date(2027, 5, 1),
      });
      return [
        ...initRothBasisState(entry!.rothBasisMeta, 2027).conversionLayers,
      ];
    };
    it("ret/J33 [RET-21] two stored conversions, 2022 and 2025, take 15,000 at 52: additional tax 500", () => {
      expect(storedLayers()).toEqual([
        { year: 2022, amount: 10_000 },
        { year: 2025, amount: 10_000 },
      ]);
      cents(
        rothYear({
          birthYear: 1975,
          year: 2027,
          regular: 0,
          conversions: 20_000,
          latestConversionYear: 2025,
          conversionLayers: storedLayers(),
          take: 15_000,
        }),
        { income: 0, penalty: 500 },
      );
    });
  });

  it("ret/W4 [RET-18] Roth 401(k), 57, no Rule of 55, 150,000 with 90,000 basis, takes 60,000: additional tax 2,400", () => {
    // A designated Roth account's nonqualified distribution recovers basis
    // pro rata (IRC 72(e)(8), 402A(d); Pub 575 (2025) "Designated Roth
    // accounts"): 60,000 × 60,000 / 150,000 = 24,000 is income. The 10%
    // is on the part included in income (72(t)(1)): 2,400, not 10% of the
    // whole 60,000.
    const basis: RothBasisState = {
      contributionBasis: 90_000,
      conversionLayers: [],
      sourceYear: 2026,
      isSeeded: false,
      stale: false,
    };
    cents(
      yearDraw({
        account: owned("401k", "taxFree", 1969),
        year: 2026,
        take: 60_000,
        balance: 150_000,
        basis,
      }),
      { penalty: 2_400, penaltyFree: 0 },
    );
  });

  describe("a Roth 401(k) draw recovers a conversion in its clock: the 10% on the recaptured part too (Notice 2010-84 Q&A-13)", () => {
    // Owner 50 in 2026, no Rule of 55. The draw's basis share (IRC 72(e)(8))
    // is its basis portion; the part of it past contribution basis comes
    // from in-plan Roth rollovers first in, first out, and a rollover in its
    // five-year clock is recaptured (Q&A-12, -13; 408A(d)(3)(F)). The 10%
    // is on the income share plus what is recaptured.
    const roth401k = owned("401k", "taxFree", 1976);
    const basis = (
      contributionBasis: number,
      conversionLayers: RothBasisState["conversionLayers"],
    ): RothBasisState => ({
      contributionBasis,
      conversionLayers,
      sourceYear: 2026,
      isSeeded: false,
      stale: false,
    });

    it("ret/W5 [RET-24] 100,000 with a 20,000 conversion of 2024, takes 10,000: basis portion 2,000 all recaptured, additional tax 1,000", () => {
      cents(
        yearDraw({
          account: roth401k,
          year: 2026,
          take: 10_000,
          balance: 100_000,
          basis: basis(0, [{ year: 2024, amount: 20_000 }]),
        }),
        { penalty: 1_000, penaltyFree: 0 },
      );
    });

    it("ret/W5:fifo [RET-24] the seasoned 2018 conversion absorbs first: 75,000 from 100,000 recaptures 5,000 of 2025's, additional tax 6,500", () => {
      // Basis portion 75,000 × 20,000 / 100,000 = 15,000: 10,000 from
      // 2018's (seasoned), 5,000 from 2025's. Base 60,000 + 5,000.
      cents(
        yearDraw({
          account: roth401k,
          year: 2026,
          take: 75_000,
          balance: 100_000,
          basis: basis(0, [
            { year: 2018, amount: 10_000 },
            { year: 2025, amount: 10_000 },
          ]),
        }),
        { penalty: 6_500, penaltyFree: 0 },
      );
    });

    it("ret/W5:edge [RET-24] contributions 5,000 and a 20,000 conversion of 2024, takes 20,000 from 50,000: 5,000 recaptured, additional tax 1,500", () => {
      // Basis portion 20,000 × 25,000 / 50,000 = 10,000: past the 5,000
      // contributions by 5,000, all from 2024's conversion. Base 10,000 + 5,000.
      cents(
        yearDraw({
          account: roth401k,
          year: 2026,
          take: 20_000,
          balance: 50_000,
          basis: basis(5_000, [{ year: 2024, amount: 20_000 }]),
        }),
        { penalty: 1_500, penaltyFree: 0 },
      );
    });

    it("ret/W5:two-years [RET-24] 2026's 30,000 from 100,000 uses up 9,000 of contributions, so 2027's 20,000 from 70,000 recaptures 5,000: 1,900", () => {
      // Contributions 10,000 and a 20,000 conversion of 2024. 2026: basis
      // portion 30,000 × 30,000 / 100,000 = 9,000, all contributions, which
      // leaves 1,000. 2027: 20,000 × 21,000 / 70,000 = 6,000, past the 1,000
      // by 5,000, from 2024's conversion. Base 14,000 + 5,000.
      const start = basis(10_000, [{ year: 2024, amount: 20_000 }]);
      const after2026 = applyBasisDraw(
        start,
        drawFromBasis({
          state: start,
          orderingRule: "pro_rata",
          balanceBeforeWithdrawal: 100_000,
          withdrawal: 30_000,
        }),
      );
      cents(
        yearDraw({
          account: roth401k,
          year: 2027,
          take: 20_000,
          balance: 70_000,
          basis: after2026,
        }),
        { penalty: 1_900, penaltyFree: 0 },
      );
    });
  });

  describe("projected conversions enter basis, each on its own clock (verdict N10)", () => {
    // Single, born 1976. The engine converts 119,100 a year in 2026-2030
    // from a Traditional IRA into the same account's Roth part (regular
    // 0; the Roth part's 10,000 at the start is earnings). In 2034, age 58:
    // the 2026-2029 conversions have run their clocks (ROTH-6), so
    // 4 × 119,100 = 476,400 comes out free of tax and the 10% (ROTH-1,
    // ROTH-7). 2030's is in its clock to 12/31/2034: tax-free (basis) but
    // 10% × 119,100 = 11,910 if drawn (408A(d)(3)(F)). Balance 605,500.
    const keyOf = makeIndKey();
    const owner = { ownerPersonId: 1, ownerBirth: { year: 1976, month: 1 } };
    const traditional = makeIndividualAccount({
      name: "IRA",
      category: "ira",
      taxType: "preTax",
      startingBalance: 1_500_000,
      ...owner,
    });
    const roth: IndividualAccountInput = {
      ...traditional,
      taxType: "taxFree",
      startingBalance: 10_000,
    };
    const rothKey = keyOf(roth);

    /** The Roth part's tracked basis after the engine's five conversions. */
    function basisAfterConversions() {
      const balances = new Map([
        [keyOf(traditional), traditional.startingBalance],
        [rothKey, roth.startingBalance],
      ]);
      const rothBasis = new Map([[rothKey, initRothBasisState(null, 2026)]]);
      for (const year of [2026, 2027, 2028, 2029, 2030])
        debitConvertedParts(
          {
            accounts: [traditional, roth],
            balances,
            keyOf,
            basis: new Map(),
            rothBasis,
            year,
          },
          new Map([["ira", 119_100]]),
        );
      return rothBasis.get(rothKey)!;
    }

    /** 2034's draw of `take` from the Roth part at 605,500. */
    function draw2034(take: number) {
      const basis = basisAfterConversions();
      const exposure = computeWithdrawalEligibility({
        year: 2034,
        indAccounts: [roth],
        indBalance: new Map([[rothKey, 605_500]]),
        indKey: keyOf,
        indBasis: new Map([[rothKey, basis]]),
      });
      const penalty = computeEarlyWithdrawalPenalty({
        exposure,
        withdrawnByKey: new Map([[rothKey, take]]),
      }).penaltyCost;
      const split = splitRothWithdrawalForTax({
        accounts: [{ indKey: rothKey, ownerBirth: owner.ownerBirth }],
        draws: new Map([
          [
            rothKey,
            drawFromBasis({
              state: basis,
              orderingRule: getAccountTypeConfig("ira").rothOrderingRules!,
              balanceBeforeWithdrawal: 605_500,
              withdrawal: take,
            }),
          ],
        ]),
        year: 2034,
      });
      return {
        penaltyFree: exposure.byKey.get(rothKey)!.penaltyFreeAmount,
        income: split.taxableGrowth,
        penalty,
      };
    }

    it("ret/E25 [RET-24] 476,400 is penalty-free in 2034 and comes out with no income or additional tax", () => {
      cents(draw2034(476_400), { penaltyFree: 476_400, income: 0, penalty: 0 });
    });

    it("ret/E25:clock [RET-24] 2030's conversion, still in its clock, is tax-free but bears the 10%: 11,910", () => {
      cents(draw2034(595_500), {
        penaltyFree: 476_400,
        income: 0,
        penalty: 11_910,
      });
    });
  });
});

// ── Blocked, with an item that unblocks them ────────────────────────────

describe("answer key: retirement penalty cases blocked on a feature", () => {
  // Inputs and figures for each are in the answer key's Retirement rules.
  const IRA_BASIS = 'v0.11 Retirement rules "No IRA basis input"';
  // E3: IRA 20,000 at 45 with 25% basis pro rata: 1,500. P6: Amy's QCD
  // from an IRA of 30,000 with 10,000 basis (taxable first): 20,000.
  it.todo(`ret/E3: blocked on ${IRA_BASIS}`);
  it.todo(`ret/P6: blocked on ${IRA_BASIS}`);
  // E16: a 2023 conversion of 30,000 of which 10,000 was nontaxable, 52,
  // takes 25,000 in 2026: 2,000 (the taxable part first, ROTH-2; only it
  // is charged, 408A(d)(3)(F)(ii); verdict N6). Ledgr's Roth basis has no
  // field for a conversion's nontaxable part, which comes from IRA basis,
  // so the case has no input to carry it (checked on its first run, as
  // the plan asked).
  it.todo(`ret/E16: blocked on ${IRA_BASIS}`);

  // D1-D6: a spouse's death (filing status, inherited RMDs, the survivor's
  // benefit, the death exception); D7 above is the one that needs none.
  const FIRST_DEATH =
    'v0.11 Retirement rules "Add: survivor benefit and first death"';
  it.todo(`ret/D1: blocked on ${FIRST_DEATH}`);
  it.todo(`ret/D2: blocked on ${FIRST_DEATH}`);
  it.todo(`ret/D3: blocked on ${FIRST_DEATH}`);
  it.todo(`ret/D4: blocked on ${FIRST_DEATH}`);
  it.todo(`ret/D5: blocked on ${FIRST_DEATH}`);
  it.todo(`ret/D6: blocked on ${FIRST_DEATH}`);
});
