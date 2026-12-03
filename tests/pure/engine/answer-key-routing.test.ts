/**
 * Answer key, strategies: withdrawal routing and the gross-up
 * (`.scratch/docs/drafts/answer-key.md` § Strategies; rulings in
 * `reviews/2026-11-01/rebuild/strategies-verdicts.md`, rules and cases in
 * `reviews/2026-11-01/specs/strategies.md` §§ 12-13 and § 15 C57-C69).
 * Ids are the spec's own, prefixed `strategies/` like the spending cases
 * in `answer-key-strategies.test.ts`; the bracketed part is the
 * docs/CALCULATIONS.md row.
 *
 * Functions: `routeForMode` (`engine/withdrawal-routing/index.ts`), the one
 * routing dispatch; `computeTaxFromSlots` (`engine/tax-estimation.ts`);
 * `estimateWithdrawalTaxCost` (`engine/withdrawal-solver.ts`), the gross-up
 * solver. Routing's three modes are owner designs (DESIGN 335-337; spec
 * WF-2, PC-1, BF-5): the cases check them against their stated rules.
 *
 * Tax figures are worked from the 2026 rate schedule for married filing
 * jointly (Rev. Proc. 2025-32 § 4.01 Table 1: 10% to 24,800, 12% to
 * 100,800, 22% to 211,400, 24% to 403,550) and the 2026 basic standard
 * deduction 32,200 (§ 4.14), under 65, no add-ons, so a gross ordinary
 * income G is taxed on G − 32,200: 2,480 at 57,000 and 11,600 at
 * 133,000. Gains: 0% to taxable income 98,900, 15% above (§ 4.03). Ledgr
 * prices with the Pub 15-T (2026) standard MFJ withholding table and the
 * deduction's residual (owner design, spec GU-3); for 2026 its rows are
 * the rate schedule moved by 32,200, so the figures agree to the cent
 * (the table is checked against Pub 15-T in
 * `tests/tax-data/irs-published.test.ts`).
 */
import { describe, expect, it } from "vitest";
import { cents, runOneYear } from "../../fixtures/answer-key";
import { routeForMode } from "@/lib/pure/engine/withdrawal-routing";
import { computeTaxFromSlots } from "@/lib/pure/engine/tax-estimation";
import type { WithholdingBracket } from "@/lib/pure/engine/tax-estimation";
import { estimateWithdrawalTaxCost } from "@/lib/pure/engine/withdrawal-solver";
import { NO_INCOME_BESIDE } from "@/lib/pure/engine/draw-cost";
import { getAllCategories, zeroBalance } from "@/lib/config/account-types";
import {
  setBalance,
  setBasis,
  setRoth,
  setTraditional,
} from "@/lib/pure/accounts/account-balance";
import type { AccountBalances } from "@/lib/pure/accounts/account-balances.types";
import type { AccountCategory } from "@/lib/config/account-types";
import type {
  DecumulationSlot,
  ResolvedDecumulationConfig,
} from "@/lib/pure/engine/types";
import {
  makeDecumulationConfig,
  makeTaxBuckets,
} from "../fixtures/engine-fixtures";
import { readTaxData, shippedTaxTables } from "../../helpers/tax-data";
import { acct, household } from "../fixtures/two-person-household";
import {
  noHeldLedger,
  noHeldRanking,
  noPortfolioMoney,
} from "../fixtures/no-held-ledger";
import {
  ledgerInput,
  type LedgerAccount,
  type LedgerHousehold,
} from "../../fixtures/engine-ledgers/load";

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

/** The shipped 2026 Pub 15-T standard MFJ table (input under test). */
const MFJ_2026 = readTaxData().years["2026"]!.withholding.tables["MFJ"]!
  .standard as WithholdingBracket[];
const LTCG_2026 = shippedTaxTables(2026).ltcgBrackets;
/** Rev. Proc. 2025-32 § 4.14: MFJ basic standard deduction, 2026. */
const STD_MFJ_2026 = 32_200;

type Holdings = {
  traditional?: number;
  roth?: number;
  brokerage?: number;
  basis?: number;
  hsa?: number;
};

/** The household's money: Traditional and Roth in the IRA, a brokerage
 *  with its basis, an HSA. Nothing else holds a balance. */
function holdings(h: Holdings) {
  const accountBalance = Object.fromEntries(
    getAllCategories().map((c) => [c, zeroBalance(c)]),
  ) as AccountBalances;
  setTraditional(accountBalance.ira, h.traditional ?? 0);
  setRoth(accountBalance.ira, h.roth ?? 0);
  setBalance(accountBalance.brokerage, h.brokerage ?? 0);
  setBasis(accountBalance.brokerage, h.basis ?? h.brokerage ?? 0);
  setBalance(accountBalance.hsa, h.hsa ?? 0);
  const buckets = makeTaxBuckets({
    preTax: h.traditional ?? 0,
    taxFree: h.roth ?? 0,
    afterTax: h.brokerage ?? 0,
    afterTaxBasis: h.basis ?? h.brokerage ?? 0,
    hsa: h.hsa ?? 0,
  });
  const total =
    (h.traditional ?? 0) + (h.roth ?? 0) + (h.brokerage ?? 0) + (h.hsa ?? 0);
  return { accountBalance, buckets, total };
}

/** Bracket filling at `target` (none: the mode falls back to Waterfall),
 *  IRA first, Traditional preferred. */
const bracketConfig = (): ResolvedDecumulationConfig =>
  makeDecumulationConfig({
    withdrawalRoutingMode: "bracket_filling",
    withdrawalOrder: ["ira", "brokerage", "hsa", "401k", "403b"],
  });

/** Ranked on the no-accounts parts holding `accountBalance`, brokerage at
 *  `basisRatio` (all gain unless stated). */
const bracketInfo = (
  accountBalance: AccountBalances,
  o: {
    target?: number;
    otherIncome?: number;
    basisRatio?: number;
  },
) => ({
  taxBrackets: MFJ_2026,
  ...(o.target != null ? { rothBracketTarget: o.target } : {}),
  // Other ordinary income reaches routing through `taxableSS` (the
  // field `computeBracketTraditionalCap` subtracts).
  taxableSS: o.otherIncome ?? 0,
  filingStatus: "MFJ" as const,
  ltcgBrackets: LTCG_2026,
  standardDeduction: STD_MFJ_2026,
  ranking: noHeldRanking(accountBalance, 2026, o.basisRatio ?? 0),
});

const taxRates = (target?: number) => ({
  grossUpForTaxes: true,
  traditionalFallbackRate: 0.22,
  roth: 0,
  hsa: 0,
  brokerage: 0.15,
  taxBrackets: MFJ_2026,
  taxMultiplier: 1,
  ltcgBrackets: LTCG_2026,
  standardDeduction: STD_MFJ_2026,
  ...(target != null ? { rothBracketTarget: target } : {}),
});

/** The gross-up for an after-tax need, then the routing it settles on. */
function grossUp(
  need: number,
  h: Holdings,
  o: { config?: ResolvedDecumulationConfig; target?: number } = {},
) {
  const { accountBalance, buckets, total } = holdings(h);
  const config = o.config ?? bracketConfig();
  const est = estimateWithdrawalTaxCost({
    pay: NO_INCOME_BESIDE,
    ssSurplus: 0,
    afterTaxNeed: need,
    ssIncome: 0,
    filingStatus: "MFJ",
    config,
    taxRates: taxRates(o.target),
    balances: buckets,
    accountBalance,
    totalBalance: total,
    ...noHeldLedger(accountBalance, 2026),
    rmdFloor: [],
  });
  const routed = routeForMode(
    est.targetWithdrawal,
    config,
    accountBalance,
    bracketInfo(accountBalance, { target: o.target }),
    undefined,
    noPortfolioMoney(),
  );
  return { est, ...drawn(routed.slots) };
}

/** What each source gave. */
function drawn(slots: DecumulationSlot[]) {
  const of = (c: AccountCategory) => slots.find((s) => s.category === c);
  return {
    // An HSA draw is booked as Traditional in its slot (ordinary income,
    // `withdrawal-routing/waterfall.ts:60`); it's counted under `hsa` here.
    traditional: slots
      .filter((s) => s.category !== "hsa")
      .reduce((t, s) => t + s.traditionalWithdrawal, 0),
    roth: slots.reduce((t, s) => t + s.rothWithdrawal, 0),
    brokerage: of("brokerage")?.withdrawal ?? 0,
    hsa: of("hsa")?.withdrawal ?? 0,
    "401k": of("401k")?.withdrawal ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Waterfall and Percentage (spec WF-1 to WF-4, PC-1 to PC-4)
// ---------------------------------------------------------------------------

describe("answer key: Waterfall and Percentage routing", () => {
  // A, B, C = a brokerage (all basis), an HSA and a 401(k) Traditional,
  // drawn in that order. Routing moves gross dollars; no tax enters.
  const abc = (o: { brokerage: number; hsa: number; k401: number }) => {
    const acctBal = Object.fromEntries(
      getAllCategories().map((c) => [c, zeroBalance(c)]),
    ) as AccountBalances;
    setBalance(acctBal.brokerage, o.brokerage);
    setBasis(acctBal.brokerage, o.brokerage);
    setBalance(acctBal.hsa, o.hsa);
    setTraditional(acctBal["401k"], o.k401);
    return acctBal;
  };
  const ORDER: AccountCategory[] = ["brokerage", "hsa", "401k", "403b", "ira"];
  const noBrackets = (acctBal: AccountBalances) => ({
    taxableSS: 0,
    ltcgBrackets: LTCG_2026,
    ranking: noHeldRanking(acctBal, 2026),
  });

  it("strategies/C57 [WDR-02] the order with an account cap: 30,000; 25,000; 15,000", () => {
    // A 30,000, B 50,000 capped at 25,000, C 100,000; need 70,000: A
    // empties (30,000), B gives its cap (25,000), C the rest (15,000)
    // (DESIGN: order and per-account caps; spec WF-2).
    const b = abc({ brokerage: 30_000, hsa: 50_000, k401: 100_000 });
    const r = routeForMode(
      70_000,
      makeDecumulationConfig({
        withdrawalOrder: ORDER,
        withdrawalAccountCaps: {
          "401k": null,
          "403b": null,
          ira: null,
          hsa: 25_000,
          brokerage: null,
        },
      }),
      b,
      noBrackets(b),
      undefined,
      noPortfolioMoney(),
    );
    const d = drawn(r.slots);
    cents(
      { A: d.brokerage, B: d.hsa, C: d["401k"] },
      { A: 30_000, B: 25_000, C: 15_000 },
    );
  });

  // The Roth bracket overlay (J9 (a)): on, Waterfall draws Traditional
  // first up to the target's ceiling (12%: 100,800 + 32,200 = 133,000 of
  // gross income, MFJ 2026); off, the household's own order holds.
  const overlay = (on: boolean) => {
    const b = abc({ brokerage: 500_000, hsa: 0, k401: 500_000 });
    return routeForMode(
      100_000,
      makeDecumulationConfig({
        withdrawalRoutingMode: "waterfall",
        withdrawalOrder: ORDER,
        rothBracketOverlay: on,
      }),
      b,
      {
        ...noBrackets(b),
        taxBrackets: MFJ_2026,
        rothBracketTarget: 0.12,
        standardDeduction: STD_MFJ_2026,
        filingStatus: "MFJ" as const,
      },
      undefined,
      noPortfolioMoney(),
    );
  };

  it("strategies/OVL-OFF [WDR-02] the overlay off: 100,000 from the brokerage, first in the order", () => {
    const d = drawn(overlay(false).slots);
    cents({ A: d.brokerage, C: d["401k"] }, { A: 100_000, C: 0 });
  });

  it("strategies/OVL-ON [WDR-01] the overlay on: 100,000 of Traditional, under the 133,000 ceiling", () => {
    const d = drawn(overlay(true).slots);
    cents({ A: d.brokerage, C: d["401k"] }, { A: 0, C: 100_000 });
  });

  it("strategies/C58 [WDR-02] everything empty: all of it, and 20,000 reported short", () => {
    // Same balances, no cap, need 200,000: 30,000 + 50,000 + 100,000 =
    // 180,000 drawn; 20,000 unmet, none invented (spec WF-4).
    const b = abc({ brokerage: 30_000, hsa: 50_000, k401: 100_000 });
    const r = routeForMode(
      200_000,
      makeDecumulationConfig({ withdrawalOrder: ORDER }),
      b,
      noBrackets(b),
      undefined,
      noPortfolioMoney(),
    );
    const d = drawn(r.slots);
    cents(
      { A: d.brokerage, B: d.hsa, C: d["401k"], unmet: r.unmetNeed ?? 0 },
      { A: 30_000, B: 50_000, C: 100_000, unmet: 20_000 },
    );
  });

  it("strategies/C59 [WDR-03] a share that can't be paid spills to the others pro rata", () => {
    // Shares 60/30/10, need 100,000; A 100,000, B 20,000, C 500,000. B's
    // 30,000 share is capped by its 20,000; the 10,000 left splits 60:10
    // across A and C (DESIGN 337, "placed on the others"; pro rata is the
    // spec's reading, OPEN-10): A 60,000 + 8,571.43 = 68,571.43; C
    // 10,000 + 1,428.57 = 11,428.57.
    const b = abc({ brokerage: 100_000, hsa: 20_000, k401: 500_000 });
    const r = routeForMode(
      100_000,
      makeDecumulationConfig({
        withdrawalRoutingMode: "percentage",
        withdrawalOrder: ORDER,
        withdrawalSplits: {
          brokerage: 0.6,
          hsa: 0.3,
          "401k": 0.1,
          "403b": 0,
          ira: 0,
        },
      }),
      b,
      noBrackets(b),
      undefined,
      noPortfolioMoney(),
    );
    const d = drawn(r.slots);
    cents(
      { A: d.brokerage, B: d.hsa, C: d["401k"] },
      { A: 68_571.43, B: 20_000, C: 11_428.57 },
    );
  });

  // Splits that don't sum to 100% (sent, saved, or a year's override merged
  // over earlier years): each account takes its split's part of their sum,
  // so the year draws the need, never more or less, and says the sum was off
  // (E3 ruling 2026-11-12 § 2, J8 (a): "the response says so"; a negative
  // split counts as 0).
  const splitsOf = (s: Partial<Record<AccountCategory, number>>) =>
    makeDecumulationConfig({
      withdrawalRoutingMode: "percentage",
      withdrawalOrder: ORDER,
      withdrawalSplits: {
        brokerage: 0,
        hsa: 0,
        "401k": 0,
        "403b": 0,
        ira: 0,
        ...s,
      },
    });
  const plenty = () => abc({ brokerage: 500_000, hsa: 500_000, k401: 500_000 });

  it("strategies/PC-SUM1 [WDR-03] splits summing to 120%: 100,000 drawn 50,000 / 50,000, with a warning", () => {
    // Shares 60/60, need 100,000: A 100,000 × 0.6 / 1.2 = 50,000, C the
    // same. Before, each took need × split: 60,000 + 60,000 = 120,000.
    const r = routeForMode(
      100_000,
      splitsOf({ brokerage: 0.6, "401k": 0.6 }),
      plenty(),
      noBrackets(plenty()),
      undefined,
      noPortfolioMoney(),
    );
    const d = drawn(r.slots);
    cents(
      { A: d.brokerage, C: d["401k"], unmet: r.unmetNeed ?? 0 },
      { A: 50_000, C: 50_000, unmet: 0 },
    );
    expect(r.warnings.join()).toMatch(/sum to 120%/);
  });

  it("strategies/PC-SUM2 [WDR-03] splits summing to 80%: 100,000 drawn 75,000 / 25,000, with a warning", () => {
    // Shares 60/20, need 100,000: A 100,000 × 0.6 / 0.8 = 75,000, C
    // 100,000 × 0.2 / 0.8 = 25,000. Before: 60,000 + 20,000 = 80,000.
    const r = routeForMode(
      100_000,
      splitsOf({ brokerage: 0.6, "401k": 0.2 }),
      plenty(),
      noBrackets(plenty()),
      undefined,
      noPortfolioMoney(),
    );
    const d = drawn(r.slots);
    cents(
      { A: d.brokerage, C: d["401k"], unmet: r.unmetNeed ?? 0 },
      { A: 75_000, C: 25_000, unmet: 0 },
    );
    expect(r.warnings.join()).toMatch(/sum to 80%/);
  });

  it("strategies/PC-SUM3 [WDR-03] a negative split counts as 0: 100,000 from the other share, with a warning", () => {
    // Shares 100 and −20 (sum 80% as sent): the −20 counts as 0, so the
    // sum is 100% and A gives all of it; HSA gives nothing.
    const r = routeForMode(
      100_000,
      splitsOf({ brokerage: 1, hsa: -0.2 }),
      plenty(),
      noBrackets(plenty()),
      undefined,
      noPortfolioMoney(),
    );
    const d = drawn(r.slots);
    cents(
      { A: d.brokerage, B: d.hsa, unmet: r.unmetNeed ?? 0 },
      { A: 100_000, B: 0, unmet: 0 },
    );
    expect(r.warnings.join()).toMatch(/below 0% for hsa/);
  });

  it("strategies/PC-SUM5 [WDR-03] splits summing to 0%: 100,000 placed by what each account can give", () => {
    // No share: the whole need goes to the 0%-share accounts in proportion
    // to what each can give (DESIGN 373): A 300,000 and C 100,000 of room,
    // so A 75,000 and C 25,000; nothing unmet. Before: nothing drawn and
    // nothing reported unmet.
    const b = abc({ brokerage: 300_000, hsa: 0, k401: 100_000 });
    const r = routeForMode(
      100_000,
      splitsOf({}),
      b,
      noBrackets(b),
      undefined,
      noPortfolioMoney(),
    );
    const d = drawn(r.slots);
    cents(
      { A: d.brokerage, C: d["401k"], unmet: r.unmetNeed ?? 0 },
      { A: 75_000, C: 25_000, unmet: 0 },
    );
    expect(r.warnings.join()).toMatch(/sum to 0%/);
  });

  it("strategies/PC-SUM4 [WDR-03] splits summing to 100%: no warning", () => {
    const r = routeForMode(
      100_000,
      splitsOf({ brokerage: 0.7, "401k": 0.3 }),
      plenty(),
      noBrackets(plenty()),
      undefined,
      noPortfolioMoney(),
    );
    expect(r.warnings).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Bracket filling (spec BF-1 to BF-9; Horan, JFP Nov 2006) and the
// gross-up (GU-1: G − tax(G) = need)
// ---------------------------------------------------------------------------

describe("answer key: Bracket filling", () => {
  it("strategies/C61 [WDR-04] a need under the room: G 131,409.09, all Traditional", () => {
    // Target 12%: the cap is 100,800 + 32,200 = 133,000 (BF-2). Need
    // 120,000 after tax: G − (2,480 + 0.12(G − 57,000)) = 120,000 →
    // 0.88G = 115,640 → G = 131,409.09, under the cap; tax 11,409.09.
    // Roth untouched (BF-4: Traditional only as far as the need).
    const r = grossUp(
      120_000,
      { traditional: 1_000_000, roth: 500_000 },
      { target: 0.12 },
    );
    cents(
      {
        G: r.est.targetWithdrawal,
        tax: r.est.estimatedTax,
        traditional: r.traditional,
        roth: r.roth,
      },
      { G: 131_409.09, tax: 11_409.09, traditional: 131_409.09, roth: 0 },
    );
  });

  it("strategies/C62 [WDR-04] a need over the room: Traditional 133,000, Roth 28,600", () => {
    // Need 150,000: Traditional to the cap, 133,000, tax 11,600, net
    // 121,400; qualified Roth pays the other 28,600 tax-free. G 161,600.
    const r = grossUp(
      150_000,
      { traditional: 1_000_000, roth: 500_000 },
      { target: 0.12 },
    );
    cents(
      {
        G: r.est.targetWithdrawal,
        tax: r.est.estimatedTax,
        traditional: r.traditional,
        roth: r.roth,
      },
      { G: 161_600, tax: 11_600, traditional: 133_000, roth: 28_600 },
    );
  });

  it("strategies/C63 [WDR-04] other ordinary income shrinks the room: 93,000", () => {
    // A 40,000 pension: room = 133,000 − 40,000 = 93,000 (BF-3). Routed
    // 120,000 gross: Traditional 93,000, Roth the other 27,000.
    const { accountBalance } = holdings({
      traditional: 1_000_000,
      roth: 500_000,
    });
    const r = routeForMode(
      120_000,
      bracketConfig(),
      accountBalance,
      bracketInfo(accountBalance, { target: 0.12, otherIncome: 40_000 }),
      undefined,
      noPortfolioMoney(),
    );
    const d = drawn(r.slots);
    cents(
      {
        room: r.bracketRoom!.traditionalCap,
        traditional: d.traditional,
        roth: d.roth,
      },
      { room: 93_000, traditional: 93_000, roth: 27_000 },
    );
  });

  it("strategies/C64 [WDR-04] no room: Traditional only once Roth, brokerage and HSA are gone", () => {
    // A 140,000 pension is over the 133,000 cap: room 0 (BF-3). Routed
    // 50,000 gross with Roth 30,000, brokerage 10,000 (all basis), HSA
    // 5,000: those 45,000 first, then Traditional the last 5,000 (BF-6,
    // the last resort).
    const { accountBalance } = holdings({
      traditional: 1_000_000,
      roth: 30_000,
      brokerage: 10_000,
      hsa: 5_000,
    });
    const r = routeForMode(
      50_000,
      bracketConfig(),
      accountBalance,
      bracketInfo(accountBalance, {
        target: 0.12,
        otherIncome: 140_000,
        basisRatio: 1,
      }),
      undefined,
      noPortfolioMoney(),
    );
    const d = drawn(r.slots);
    cents(
      {
        room: r.bracketRoom!.traditionalCap,
        roth: d.roth,
        brokerage: d.brokerage,
        hsa: d.hsa,
        traditional: d.traditional,
      },
      {
        room: 0,
        roth: 30_000,
        brokerage: 10_000,
        hsa: 5_000,
        traditional: 5_000,
      },
    );
  });

  it("strategies/C65 [WDR-04] the 0% gains room: Traditional 57,000, brokerage 45,480, tax 2,480", () => {
    // Target 10%: cap 24,800 + 32,200 = 57,000, tax 2,480, net 54,520.
    // Need 100,000: 45,480 more from a brokerage that is half gain (pro
    // rata, OPEN-11): gain 22,740. Ordinary taxable 24,800; the 0% top is
    // 98,900, so 74,100 of room: the gain is taxed 0% (BF-9). G 102,480,
    // tax 2,480.
    const r = grossUp(
      100_000,
      { traditional: 1_000_000, brokerage: 200_000, basis: 100_000 },
      { target: 0.1 },
    );
    cents(
      {
        G: r.est.targetWithdrawal,
        tax: r.est.estimatedTax,
        traditional: r.traditional,
        brokerage: r.brokerage,
      },
      { G: 102_480, tax: 2_480, traditional: 57_000, brokerage: 45_480 },
    );
  });

  it("strategies/C66 [WDR-04] no target: bracket filling routes as Waterfall", () => {
    // BF-7: without a `rothBracketTarget` the mode falls back to the
    // household's order. Same 100,000, same money, both modes.
    const { accountBalance } = holdings({
      traditional: 300_000,
      roth: 200_000,
      brokerage: 100_000,
      basis: 60_000,
    });
    const bracket = routeForMode(
      100_000,
      bracketConfig(),
      accountBalance,
      bracketInfo(accountBalance, {}),
      undefined,
      noPortfolioMoney(),
    );
    const waterfall = routeForMode(
      100_000,
      { ...bracketConfig(), withdrawalRoutingMode: "waterfall" },
      accountBalance,
      bracketInfo(accountBalance, {}),
      undefined,
      noPortfolioMoney(),
    );
    expect(bracket.slots).toEqual(waterfall.slots);
  });

  it("strategies/C67 [WDR-04] the last resort: Traditional above the target, G 169,666.67", () => {
    // Only Traditional, 1,000,000; need 150,000; target 12%. To the cap:
    // 133,000, tax 11,600, net 121,400; the other 28,600 at 22%:
    // 28,600 ÷ 0.78 = 36,666.67 more (BF-6). G 169,666.67, tax 19,666.67.
    const r = grossUp(150_000, { traditional: 1_000_000 }, { target: 0.12 });
    cents(
      {
        G: r.est.targetWithdrawal,
        tax: r.est.estimatedTax,
        traditional: r.traditional,
      },
      { G: 169_666.67, tax: 19_666.67, traditional: 169_666.67 },
    );
  });

  it("strategies/G8 [WDR-05] cost per dollar: the brokerage pays all 300,000, tax 3,425, HSA untouched", () => {
    // MFJ 2026, deduction 32,200, taxable Social Security 60,000; need
    // 300,000 from an HSA of 10,000 and a brokerage of 500,000 with basis
    // 375,000 (25% gain); target 12%. No Traditional, so the room goes
    // unused. Ordinary taxable 60,000 − 32,200 = 27,800: tax 2,480 +
    // 0.12 × 3,000 = 2,840; 0% gains room 98,900 − 27,800 = 71,100.
    // Decision G5 ranks by cost per dollar: a brokerage dollar costs 15%
    // × 25% = 3.75¢ against the HSA's 12¢ (HSA draws are ordinary
    // income), so the brokerage pays all 300,000: gain 75,000, 3,900 over
    // the room at 15% = 585. Tax 2,840 + 585 = 3,425, HSA untouched.
    const run = () => {
      const h = { hsa: 10_000, brokerage: 500_000, basis: 375_000 };
      const { accountBalance } = holdings(h);
      const r = routeForMode(
        300_000,
        bracketConfig(),
        accountBalance,
        bracketInfo(accountBalance, {
          target: 0.12,
          otherIncome: 60_000,
          basisRatio: 0.75,
        }),
        undefined,
        noPortfolioMoney(),
      );
      const tax = computeTaxFromSlots({
        rothTaxableGrowth: 0,
        penaltyCost: 0,
        slots: r.slots,
        taxableSS: 60_000,
        balances: { afterTax: 500_000, afterTaxBasis: 375_000 },
        brokerageBasisRatio: 0.75,
        taxRates: taxRates(0.12),
        filingStatus: "MFJ",
      }).taxCost;
      return { tax, hsa: drawn(r.slots).hsa };
    };
    cents(run(), { tax: 3_425, hsa: 0 });
  });

  it("strategies/BF-EDGE [WDR-05] a floor a cent either side of the 22% edge moves the draw by a cent", () => {
    // MFJ 2026, target 12%, no Traditional: other ordinary income 132,999.99
    // or 133,000.01 sits a cent under or over the 22% edge (100,800 +
    // 32,200 = 133,000). Need 30,000 from an HSA of 50,000 and a brokerage
    // of 200,000 that is all gain. Ordinary taxable is past the 0% gains top
    // (98,900), so a brokerage dollar pays 15%; an HSA dollar pays the rate
    // of the bracket it lands in. Under the edge only one cent of room is
    // left at 12%: the HSA gives 0.01, then the brokerage 29,999.99 at 15%,
    // ahead of the HSA's 22%. Over it, the brokerage gives all 30,000.
    const h = { hsa: 50_000, brokerage: 200_000, basis: 0 };
    const route = (otherIncome: number) => {
      const { accountBalance } = holdings(h);
      return drawn(
        routeForMode(
          30_000,
          bracketConfig(),
          accountBalance,
          bracketInfo(accountBalance, {
            target: 0.12,
            otherIncome,
            basisRatio: 0,
          }),
          undefined,
          noPortfolioMoney(),
        ).slots,
      );
    };
    const under = route(132_999.99);
    const over = route(133_000.01);
    cents(
      {
        underHsa: under.hsa,
        underBrokerage: under.brokerage,
        overHsa: over.hsa,
        overBrokerage: over.brokerage,
      },
      {
        underHsa: 0.01,
        underBrokerage: 29_999.99,
        overHsa: 0,
        overBrokerage: 30_000,
      },
    );
  });

  describe("conversions on, 30,000 of Traditional left, target 12%", () => {
    // MFJ 2026, under 65, no other income. Need 100,000 from Traditional
    // 30,000 and an all-gain brokerage of 500,000. Traditional gives its
    // 30,000; a conversion can fill nothing more, as none is left, so no
    // room is held for it. Ordinary income 30,000 leaves 2,200 of the
    // 32,200 deduction and the 0% band to 98,900 of taxable income:
    // 2,200 + 98,900 = 101,100 of gains free, so the brokerage's 70,000
    // costs 0 (IRC § 1(h); QDCG worksheet). Holding the 12% room
    // (133,000 − 30,000) for a conversion that can't happen put the
    // gains past the 0% top, at 15%, with no free capacity.
    const route = (conversion: { source?: number; enabled?: boolean }) => {
      const { accountBalance } = holdings({
        traditional: 30_000,
        brokerage: 500_000,
        basis: 0,
      });
      return routeForMode(
        100_000,
        bracketConfig(),
        accountBalance,
        {
          ...bracketInfo(accountBalance, { target: 0.12, basisRatio: 0 }),
          conversionsEnabled: conversion.enabled ?? true,
          ...(conversion.source !== undefined && {
            conversionSource: conversion.source,
          }),
        },
        undefined,
        noPortfolioMoney(),
      );
    };
    const figures = (r: ReturnType<typeof route>) => ({
      brokerage: drawn(r.slots).brokerage,
      cost: r.tierBreakdown?.[0]?.costRate ?? -1,
      free: r.brokerageZeroLtcgCapacity ?? -1,
    });
    it("strategies/BF-CR1 [WDR-05] no Traditional left to convert: nothing is held, the 70,000 of gains are free", () => {
      cents(figures(route({ source: 30_000 })), {
        brokerage: 70_000,
        cost: 0,
        free: 101_100,
      });
    });
    it("strategies/BF-CR2 [WDR-05] a year that opts out (its callers pass conversions off for a 0 target) holds nothing either", () => {
      cents(figures(route({ source: 1_000_000, enabled: false })), {
        brokerage: 70_000,
        cost: 0,
        free: 101_100,
      });
    });
    it("strategies/BF-CR3 [WDR-05] with Traditional to convert, the 12% room is held: gains at 15%, none free", () => {
      cents(figures(route({ source: 1_000_000 })), {
        brokerage: 70_000,
        cost: 0.15,
        free: 0,
      });
    });
  });

  describe("strategies/BF-CR4 a year's conversion target reaches the reservation", () => {
    // MFJ 2026, both born 1966 (60), retired, no Social Security. A holds
    // a Traditional IRA of 1,000,000 and an all-gain brokerage of 500,000;
    // bracket filling at 10%, conversions on with the plan's target 22%;
    // spending 104,520. Traditional fills to the 10% top: 24,800 + 32,200
    // = 57,000, tax 2,480. With the 22% room held for the conversion (to
    // 211,400 + 32,200 = 243,600), the brokerage's gains stack above it:
    // none in the 0% band. A 2026 conversion target of 0 (the override's
    // opt-out, which wins over the plan's) holds nothing: the gains stack
    // on 24,800 of taxable income, 98,900 − 24,800 = 74,100 of them at 0%,
    // so the 50,000 drawn costs nothing: W 107,000, tax 2,480.
    const person = (id: "A" | "B") => ({
      id,
      primary: id === "A",
      birthDate: "1966-01-15",
      ssAnnualToday: 0,
      ssStartAge: 67,
      jobs: [],
    });
    const accounts: LedgerAccount[] = [
      {
        id: "A-ira",
        owner: "A",
        category: "ira",
        tax: "traditional",
        parent: "Retirement",
        balance: 1_000_000,
      },
      {
        id: "A-brokerage",
        owner: "A",
        category: "brokerage",
        tax: "brokerage",
        parent: "Retirement",
        balance: 500_000,
        basis: 0,
      },
    ];
    const h: LedgerHousehold = {
      filingStatus: "MFJ",
      inflation: "0",
      limitGrowth: "0",
      taxMultiplier: 1,
      spendingStrategy: "fixed",
      withdrawalRouting: "bracket_filling",
      lumpSums: [],
      people: [person("A"), person("B")],
      accounts,
      contributions: [],
      returnRates: [{ fromAge: 0, rate: "0" }],
      annualSpendingToday: 104_520,
      waterfall: accounts.map((a) => a.id),
      endYear: 2028,
    };
    const year = (override?: number) => {
      const input = ledgerInput(h, { rothBracketTarget: 0.1 });
      const rates = input.decumulationDefaults.distributionTaxRates;
      rates.enableRothConversions = true;
      rates.rothConversionTarget = 0.22;
      if (override !== undefined)
        input.decumulationOverrides = [
          { year: 2026, rothConversionTarget: override },
        ];
      const row = runOneYear(input, 2026);
      if (row.phase !== "decumulation") throw new Error("2026 isn't retired");
      return row;
    };
    it("strategies/BF-CR4 [WDR-05] the plan's 22% target holds the room: no gains free", () => {
      cents(year().brokerageZeroLtcgCapacity ?? -1, 0);
    });
    it("strategies/BF-CR4:override [WDR-05] a 2026 target of 0 holds nothing: 74,100 of gains free, W 107,000, tax 2,480", () => {
      const row = year(0);
      cents(
        {
          free: row.brokerageZeroLtcgCapacity ?? -1,
          withdrawal: row.totalWithdrawal,
          tax: row.taxCost,
          converted: row.rothConversionAmount ?? 0,
        },
        { free: 74_100, withdrawal: 107_000, tax: 2_480, converted: 0 },
      );
    });
  });

  describe("strategies/CZ a conversion rate of 0 is off; a bracket target of 0 converts the 0% room", () => {
    // MFJ 2026, both born 1980 (46), retired, no Social Security. A holds
    // a brokerage of 500,000, all basis, drawn first, and a Traditional
    // IRA of 1,000,000 the draw avoids (penalty-exposed before 59½); a
    // conversion owes no 10% penalty. Spending 50,000 comes from the
    // brokerage, no taxable income. Conversions on: a target of 0% fills
    // the 0% band's top, gross 32,200 (the deduction). A conversion rate
    // of 0 set on its own turns conversions off (Q-conversion-zero-2 (a));
    // a bracket target of 0 the conversion falls back to is the 0% band,
    // as it is for withdrawals, so it converts the 0% room.
    const person = (id: "A" | "B") => ({
      id,
      primary: id === "A",
      birthDate: "1980-01-15",
      ssAnnualToday: 0,
      ssStartAge: 67,
      jobs: [],
    });
    const accounts: LedgerAccount[] = [
      {
        id: "A-brokerage",
        owner: "A",
        category: "brokerage",
        tax: "brokerage",
        parent: "Retirement",
        balance: 500_000,
        basis: 500_000,
      },
      {
        id: "A-ira",
        owner: "A",
        category: "ira",
        tax: "traditional",
        parent: "Retirement",
        balance: 1_000_000,
      },
    ];
    const h: LedgerHousehold = {
      filingStatus: "MFJ",
      inflation: "0",
      limitGrowth: "0",
      taxMultiplier: 1,
      spendingStrategy: "fixed",
      withdrawalRouting: "waterfall",
      lumpSums: [],
      people: [person("A"), person("B")],
      accounts,
      contributions: [],
      returnRates: [{ fromAge: 0, rate: "0" }],
      annualSpendingToday: 50_000,
      waterfall: accounts.map((a) => a.id),
      endYear: 2028,
    };
    const converted = (t: { conversion: number | null; bracket?: number }) => {
      const input = ledgerInput(h, { rothBracketTarget: t.bracket });
      const rates = input.decumulationDefaults.distributionTaxRates;
      rates.enableRothConversions = true;
      rates.rothConversionTarget = t.conversion ?? undefined;
      const row = runOneYear(input, 2026);
      if (row.phase !== "decumulation") throw new Error("2026 isn't retired");
      return {
        converted: row.rothConversionAmount ?? 0,
        withdrawal: row.totalWithdrawal,
      };
    };
    it("strategies/CZ1 [RET-10] the plan's conversion target of 0 converts nothing", () => {
      cents(converted({ conversion: 0 }), { converted: 0, withdrawal: 50_000 });
    });
    it("strategies/CZ2 [RET-10] no conversion target and a bracket target of 0 converts the 0% band's room: 32,200", () => {
      cents(converted({ conversion: null, bracket: 0 }), {
        converted: 32_200,
        withdrawal: 50_000,
      });
    });
    it("strategies/CZ3 [RET-10] the plan's 10% target converts to the 10% band's top: 24,800 + 32,200 = 57,000", () => {
      cents(converted({ conversion: 0.1 }), {
        converted: 57_000,
        withdrawal: 50_000,
      });
    });
  });

  it("strategies/BF-K [WDR-05] at a tax multiplier of 3 the HSA (the 50% cap) goes before 20% gains scaled to 60%: HSA 50,000, brokerage 49,100, tax 450,000", () => {
    // MFJ 2026, target 35%, multiplier 3 (D12.16; OD-3 Rec (a): the ranking
    // uses the scaled rates). Need 900,000 from Traditional 2,000,000, an HSA
    // of 50,000 and a brokerage of 500,000 that is all gain. Traditional fills
    // to the 37% edge, gross 768,700 + 32,200 = 800,900, where the tax is
    // 206,583.50: × 3 is over half of gross income, so ordinary tax is capped
    // at 50% (MAX_EFFECTIVE_TAX_RATE) and an HSA dollar costs 50¢. A gain
    // dollar (taxable income past 613,700) costs 20% × 3 = 60¢ stacked, at
    // most 50¢ as ordinary income (line 25), plus the unscaled 3.8% NIIT:
    // 53.8¢. So the HSA's 50,000 goes first, the brokerage gives 49,100.
    // Tax: ordinary 850,900 × 50% = 425,450; gains min(3 × 20% × 49,100 =
    // 29,460, 450,000 − 425,450 = 24,550) = 24,550; 450,000 in all (NIIT
    // 3.8% × 49,100 = 1,865.80 on top, against 3,765.80 had the brokerage
    // paid all 99,100 as the unscaled 37% vs 23.8% order would).
    const h = { traditional: 2_000_000, hsa: 50_000, brokerage: 500_000 };
    const { accountBalance } = holdings({ ...h, basis: 0 });
    const r = routeForMode(
      900_000,
      bracketConfig(),
      accountBalance,
      {
        ...bracketInfo(accountBalance, { target: 0.35, basisRatio: 0 }),
        taxMultiplier: 3,
      },
      undefined,
      noPortfolioMoney(),
    );
    const tax = computeTaxFromSlots({
      rothTaxableGrowth: 0,
      penaltyCost: 0,
      slots: r.slots,
      taxableSS: 0,
      balances: { afterTax: 500_000, afterTaxBasis: 0 },
      brokerageBasisRatio: 0,
      taxRates: { ...taxRates(0.35), taxMultiplier: 3 },
      filingStatus: "MFJ",
    }).taxCost;
    const d = drawn(r.slots);
    cents(
      {
        traditional: d.traditional,
        hsa: d.hsa,
        brokerage: d.brokerage,
        tax,
      },
      { traditional: 800_900, hsa: 50_000, brokerage: 49_100, tax: 450_000 },
    );
  });

  // BF-K through whole engine years, so the multiplier has to reach the walk
  // from each place that builds its bracket input: the real year
  // (year-draws), the gross-up's estimate (withdrawal-solver) and the gap
  // year (gap-year-draw). Without it the walk compares the unscaled 37%
  // with 20% + 3.8% and draws the brokerage first. MFJ, both born 1960 (66
  // in 2026), no Social Security, multiplier 3, bracket filling at 35%,
  // 0% return and inflation. A holds an HSA of 50,000 and a brokerage of
  // 500,000 that is all gain. Deduction 32,200 + 2 × 1,650 (65+, married)
  // = 35,500; the senior deduction is gone (MAGI far past 250,000).
  const kHousehold = (o: {
    spending: number;
    traditional?: number;
    wages?: number;
  }): LedgerHousehold => {
    const job = (end: string, salary: number) => [
      { employer: "E", start: "2000-01-01", end, salary, salaryGrowth: "0" },
    ];
    const person = (id: "A" | "B", jobs: ReturnType<typeof job> | []) => ({
      id,
      primary: id === "A",
      birthDate: "1960-01-15",
      ssAnnualToday: 0,
      ssStartAge: 67,
      jobs,
    });
    const own = (id: string, a: Omit<LedgerAccount, "id" | "owner">) => ({
      id,
      owner: "A",
      ...a,
    });
    const accounts: LedgerAccount[] = [
      ...(o.traditional
        ? [
            own("A-ira", {
              category: "ira",
              tax: "traditional",
              parent: "Retirement",
              balance: o.traditional,
            }),
          ]
        : []),
      own("A-brokerage", {
        category: "brokerage",
        tax: "brokerage",
        parent: "Retirement",
        balance: 500_000,
        basis: 0,
      }),
      own("A-hsa", {
        category: "hsa",
        tax: "hsa",
        parent: "Retirement",
        balance: 50_000,
      }),
    ];
    return {
      filingStatus: "MFJ",
      inflation: "0",
      limitGrowth: "0",
      taxMultiplier: 3,
      spendingStrategy: "fixed",
      withdrawalRouting: "bracket_filling",
      lumpSums: [],
      // With wages, A's $0 job ended in 2020 marks A retired, so B's
      // working years are gap years.
      people: o.wages
        ? [
            person("A", job("2020-12-31", 0)),
            person("B", job("2030-12-31", o.wages)),
          ]
        : [person("A", []), person("B", [])],
      accounts,
      contributions: [],
      returnRates: [{ fromAge: 0, rate: "0" }],
      annualSpendingToday: o.spending,
      waterfall: accounts.map((a) => a.id),
      endYear: 2028,
    };
  };

  it("strategies/BF-K:year [WDR-05] a retired year at a multiplier of 3 draws the HSA before the gains: W 904,200, HSA 50,000, brokerage 50,000, tax 454,000", () => {
    // Traditional IRA 2,000,000, retired. Traditional fills to the 37%
    // edge: 768,700 + 35,500 = 804,200, where 3 × 206,583.50 is past half
    // of gross income, so ordinary tax is capped at 50% and an HSA dollar
    // costs 50¢ against a gain's 53.8¢ (BF-K). With G drawn from the
    // brokerage after the whole HSA: W = 854,200 + G; tax = 50% × W (the
    // gains' 60% stacked is held to 50% as ordinary) + 3.8% NIIT × G;
    // spending W − tax = 427,100 + 0.462 G. Spending 450,200 → G = 50,000:
    // W 904,200, tax 452,100 + 1,900 = 454,000.
    const row = runOneYear(
      ledgerInput(kHousehold({ spending: 450_200, traditional: 2_000_000 }), {
        rothBracketTarget: 0.35,
      }),
      2026,
    );
    if (row.phase !== "decumulation") throw new Error("2026 isn't retired");
    const d = drawn(row.slots);
    cents(
      {
        withdrawal: row.totalWithdrawal,
        traditional: d.traditional,
        hsa: d.hsa,
        brokerage: d.brokerage,
        tax: row.taxCost,
      },
      {
        withdrawal: 904_200,
        traditional: 804_200,
        hsa: 50_000,
        brokerage: 50_000,
        tax: 454_000,
      },
    );
  });

  it("strategies/BF-K:gap [WDR-05] a gap year at a multiplier of 3 draws the HSA before the gains, its tax 50% of the draw", () => {
    // B works on at 700,000. Taxable wages 700,000 − 35,500 = 664,500, tax
    // 116,896 + 35% × 152,050 = 170,113.50; × 3 = 510,340.50 is past half
    // of 700,000, so ordinary tax is capped at 50%: an HSA dollar costs
    // 50¢. A gain dollar sits past 613,700 at 20% × 3 = 60¢, at most 50¢
    // as ordinary, plus 3.8% NIIT (MAGI past 250,000): 53.8¢. So a draw
    // under the HSA's 50,000 comes all from the HSA, taxed at 50%.
    // The pay brings home B's paycheck net (decision D7), withheld on the
    // 2026 MFJ table with no multiplier: a check 58,333.33; withheld on
    // 699,999.96 − 32,200 = 667,799.96 a year, 116,896 + 35% × 155,349.96
    // = 171,268.49, 14,272.37 a check; Social Security 184,500 × 6.2% / 12
    // = 953.25; Medicare 845.83 and Additional Medicare 0.9% past the
    // employer's 200,000, 375.00. Net 41,886.87; the year 502,642.44, so
    // spending 521,692.44 leaves a 19,050 need for the draw (the draw's
    // size isn't checked here).
    const row = runOneYear(
      ledgerInput(kHousehold({ spending: 521_692.44, wages: 700_000 }), {
        rothBracketTarget: 0.35,
      }),
      2026,
    );
    const gap = row.phase === "accumulation" ? row.gapDraw : undefined;
    if (!gap || gap.withdrawal <= 0) throw new Error("2026 isn't a gap year");
    const d = drawn(gap.slots);
    cents(
      {
        hsaShare: d.hsa / gap.withdrawal,
        brokerage: d.brokerage,
        taxRate: gap.taxCost / gap.withdrawal,
      },
      { hsaShare: 1, brokerage: 0, taxRate: 0.5 },
    );
  });

  // The draw pays its own tax: W − tax(W) = need. On BF-K:gap's household an
  // HSA dollar costs 50¢, so a 19,050 need draws 38,100 and pays 19,050.
  // At spending 578,281.44 the need is 578,281.44 − 502,642.44 = 75,639: the whole
  // HSA (50,000, tax 25,000) and then gains at 53.8¢, G = 50,639 / 0.462
  // = 109,608.23.
  const gapPaysItsTax = (o: {
    spending: number;
    need: number;
    hsa: number;
    brokerage: number;
  }) => {
    const { spending, ...want } = o;
    const row = runOneYear(
      ledgerInput(kHousehold({ spending, wages: 700_000 }), {
        rothBracketTarget: 0.35,
      }),
      2026,
    );
    const gap = row.phase === "accumulation" ? row.gapDraw : undefined;
    if (!gap) throw new Error("2026 isn't a gap year");
    const d = drawn(gap.slots);
    cents(
      {
        need: gap.need,
        hsa: d.hsa,
        brokerage: d.brokerage,
        proceeds: gap.withdrawal - gap.taxCost,
        unmet: gap.unmetNeed,
      },
      { ...want, proceeds: o.need, unmet: 0 },
      0.02,
    );
  };

  it("engine/GU-K1 [ENG-15] a gap year at a multiplier of 3: a 19,050 need draws 38,100 from the HSA, tax 19,050, nothing unmet", () => {
    gapPaysItsTax({
      spending: 521_692.44,
      need: 19_050,
      hsa: 38_100,
      brokerage: 0,
    });
  });

  it("engine/GU-K2 [ENG-15] a gap year at a multiplier of 3: a 75,639 need draws the whole HSA and 109,608.23 of gains, nothing unmet", () => {
    gapPaysItsTax({
      spending: 578_281.44,
      need: 75_639,
      hsa: 50_000,
      brokerage: 109_608.23,
    });
  });
});

describe("answer key: the gross-up", () => {
  const waterfall = () =>
    makeDecumulationConfig({
      withdrawalOrder: ["ira", "brokerage", "hsa", "401k", "403b"],
    });

  it("strategies/C68 [WDR-06] one bracket: G 63,227.27, tax 3,227.27", () => {
    // All Traditional, net 60,000: 60,000 = G − (2,480 + 0.12(G −
    // 57,000)) → 0.88G = 55,640 → G = 63,227.27; tax 3,227.27 (GU-1).
    const r = grossUp(
      60_000,
      { traditional: 5_000_000 },
      { config: waterfall() },
    );
    cents(
      { G: r.est.targetWithdrawal, tax: r.est.estimatedTax },
      { G: 63_227.27, tax: 3_227.27 },
    );
  });

  it("strategies/C69 [WDR-06] across a bracket: G 169,666.67, tax 19,666.67", () => {
    // Net 150,000: at 133,000 the tax is 11,600 (net 121,400); the other
    // 28,600 at 22%: G = 133,000 + 28,600 ÷ 0.78 = 169,666.67; tax
    // 19,666.67.
    const r = grossUp(
      150_000,
      { traditional: 5_000_000 },
      { config: waterfall() },
    );
    cents(
      { G: r.est.targetWithdrawal, tax: r.est.estimatedTax },
      { G: 169_666.67, tax: 19_666.67 },
    );
  });
});

// ---------------------------------------------------------------------------
// N3: the RMD and bracket filling, through the engine (decision D1, UD-04)
// ---------------------------------------------------------------------------

describe("answer key: RMD dollars and the year's need", () => {
  // MFJ, both born 1949 (77 in 2026), retired; Traditional IRA 5,000,000
  // and Roth IRA 1,000,000 (Ann's); bracket filling at 12%; flat returns,
  // no inflation. Tax at the 2026 MFJ schedule with the 32,200 deduction
  // and no 65+ add-ons (the strategies harness's rates).
  // The RMD: 5,000,000 ÷ 22.9 (Pub 590-B Table III, 77) = 218,340.61; its
  // tax on 186,140.61 taxable = 11,600 + 0.22 × 85,340.61 = 30,374.93;
  // net 187,965.68. Decision D1 (UD-04): RMD dollars count toward the need
  // first, other sources cover only what's left, the excess is reinvested.
  const n3Year = (need: number) => {
    const row = runOneYear(
      household(
        [
          acct("Traditional IRA", "ira", 5_000_000, 1, "preTax"),
          acct("Roth IRA", "ira", 1_000_000, 1, "taxFree"),
        ],
        {
          asOfDate: new Date(2026, 0, 1),
          currentAge: 77,
          birthYear: 1949,
          retirementYear: 2026,
          projectionEndYear: 2029,
          annualExpenses: need,
          decumulationAnnualExpenses: need,
          inflationRate: 0,
          returnRates: [{ label: "Age 0", rate: 0 }],
          socialSecurityEntries: [1, 2].map((personId) => ({
            personId,
            personName: personId === 1 ? "Ann" : "Bo",
            birthYear: 1949,
            startAge: 70,
            annualAmount: 0,
          })),
          perPersonBirthYears: [1949, 1949],
        },
        {
          withdrawalRoutingMode: "bracket_filling",
          withdrawalOrder: ["ira", "brokerage", "hsa", "401k", "403b"],
          withdrawalSplits: {
            ira: 1,
            brokerage: 0,
            hsa: 0,
            "401k": 0,
            "403b": 0,
          },
          withdrawalTaxPreference: {
            "401k": "traditional",
            ira: "traditional",
          },
          distributionTaxRates: {
            rothBracketOverlay: true,
            ...shippedTaxTables(2026),
            traditionalFallbackRate: 0.22,
            roth: 0,
            hsa: 0,
            brokerage: 0.15,
            rothBracketTarget: 0.12,
            taxBrackets: MFJ_2026,
            taxMultiplier: 1,
            standardDeduction: STD_MFJ_2026,
          },
        },
      ),
      2026,
    );
    if (row.phase !== "decumulation") throw new Error("2026 isn't retired");
    return {
      rmd: row.rmdAmount ?? 0,
      traditional: row.totalTraditionalWithdrawal,
      roth: row.totalRothWithdrawal,
      tax: row.taxCost,
      excess: row.rmdExcessAmount,
    };
  };

  it("strategies/N3 [WDR-04] the RMD covers a 150,000 need: no Roth", () => {
    // The RMD's net 187,965.68 covers the need alone: no Roth. Excess past
    // the need and the RMD's tax: 218,340.61 − 150,000 − 30,374.93 =
    // 37,965.68, reinvested. (Before D1, routing ran first: Traditional to
    // the 133,000 cap, Roth 28,600, then the RMD on top.)
    cents(
      n3Year(150_000),
      {
        rmd: 218_340.61,
        traditional: 218_340.61,
        roth: 0,
        tax: 30_374.93,
        excess: 37_965.68,
      },
      1,
    );
  });

  it("strategies/N3:short [WDR-04] a 250,000 need: Roth only past the RMD", () => {
    // The RMD's net 187,965.68 leaves 250,000 − 187,965.68 = 62,034.32,
    // which qualified Roth pays tax-free (the RMD already fills the 12%
    // room). No excess. (Before D1: Traditional 133,000 and Roth 128,600
    // routed, the RMD's 85,340.61 on top, 66,565.68 of it reinvested.)
    cents(
      n3Year(250_000),
      {
        rmd: 218_340.61,
        traditional: 218_340.61,
        roth: 62_034.32,
        tax: 30_374.93,
        excess: 0,
      },
      1,
    );
  });
});
