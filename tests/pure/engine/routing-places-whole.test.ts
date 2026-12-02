/**
 * Every routing mode draws its target to the cent: the slots plus what it
 * reports unmet are the target. The gross-up reads a trial's delivery as the
 * target less `unmetNeed`, so a router that draws a cent more than that is
 * taxed and spent on a cent the solve never saw.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { routeForMode } from "@/lib/pure/engine/withdrawal-routing";
import { getAllCategories } from "@/lib/config/account-types";
import type { AccountCategory } from "@/lib/config/account-types";
import type { EligibilityRecord } from "@/lib/pure/accounts/eligibility";
import {
  makeAccountBalances,
  makeDecumulationConfig,
  TEST_BRACKETS,
} from "../fixtures/engine-fixtures";
import { shippedTaxTables } from "../../helpers/tax-data";
import { noHeldRanking, noPortfolioMoney } from "../fixtures/no-held-ledger";

const NUM_RUNS = parseInt(process.env.FAST_CHECK_NUM_RUNS ?? "200", 10);

const cents = (max: number) => fc.integer({ min: 0, max: max * 100 });
const byCategory = (amount: number, cat: AccountCategory = "401k") =>
  Object.fromEntries(
    getAllCategories().map((c) => [c, c === cat ? amount : 0]),
  ) as Record<AccountCategory, number>;

/** The 401k's Traditional money behind the penalty: excluded, or allowed as a
 *  last resort (the two-pass path). */
function lockedTraditional(
  amount: number,
  allowed: boolean,
): EligibilityRecord {
  const exposed = byCategory(amount);
  const still = byCategory(allowed ? 0 : amount);
  return {
    byKey: new Map(),
    totalPenaltyExposed: amount,
    penaltyExposedTrad: exposed,
    penaltyExposedRoth: byCategory(0),
    penaltyExposedTotal: exposed,
    penaltyExposedTradStillExcluded: still,
    penaltyExposedRothStillExcluded: byCategory(0),
    penaltyExposedTotalStillExcluded: still,
    totalPenaltyExposedStillExcluded: allowed ? 0 : amount,
    reachableByCategory: {},
  };
}

const routing = fc.record({
  mode: fc.constantFrom("waterfall", "percentage", "bracket_filling"),
  overlay: fc.boolean(),
  splits: fc.array(fc.integer({ min: 0, max: 5 }), {
    minLength: 5,
    maxLength: 5,
  }),
  preTax: cents(200_000),
  taxFree: cents(100_000),
  hsa: cents(20_000),
  afterTax: cents(100_000),
  target: cents(400_000),
  lock: fc.constantFrom("none", "excluded", "lastResort"),
  lockShare: fc.double({ min: 0, max: 1, noNaN: true }),
});

describe("routing places the whole target", () => {
  it("slots plus unmet need are the target, to the cent, in every mode", () => {
    fc.assert(
      fc.property(routing, (r) => {
        const balances = makeAccountBalances({
          preTax: r.preTax / 100,
          taxFree: r.taxFree / 100,
          hsa: r.hsa / 100,
          afterTax: r.afterTax / 100,
          afterTaxBasis: Math.floor(r.afterTax / 2) / 100,
        });
        const config = makeDecumulationConfig({
          withdrawalRoutingMode: r.mode,
          rothBracketOverlay: r.overlay,
          withdrawalSplits: Object.fromEntries(
            getAllCategories().map((c, i) => [c, r.splits[i]! / 10]),
          ) as Record<AccountCategory, number>,
        });
        const locked = Math.floor(
          balances["401k"].structure === "roth_traditional"
            ? balances["401k"].traditional * 100 * r.lockShare
            : 0,
        );
        const exposure =
          r.lock === "none" || locked === 0
            ? undefined
            : lockedTraditional(locked / 100, r.lock === "lastResort");
        const result = routeForMode(
          r.target / 100,
          config,
          balances,
          {
            taxBrackets: TEST_BRACKETS,
            rothBracketTarget: 0.12,
            taxableSS: 0,
            ltcgBrackets: shippedTaxTables().ltcgBrackets,
            ranking: noHeldRanking(balances, 2030),
          },
          exposure,
          noPortfolioMoney(),
        );
        const drawn = result.slots.reduce(
          (t, s) => t + Math.round(s.withdrawal * 100),
          0,
        );
        const unmet = Math.round((result.unmetNeed ?? 0) * 100);
        expect(drawn + unmet).toBe(r.target);
        for (const s of result.slots)
          expect(s.withdrawal).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
