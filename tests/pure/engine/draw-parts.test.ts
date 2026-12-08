/**
 * draw-parts.ts: a year's routed draw followed to each part, the one path the
 * solver's trial and the real year share.
 */
import { describe, expect, it } from "vitest";
import {
  drawFromParts,
  rothOwnersOf,
} from "@/lib/pure/engine/individual-accounts/draw-parts";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import { PERF_CATEGORY_RETIREMENT } from "@/lib/config/display-labels";

const ira = (name: string, id: number) => ({
  name,
  category: "ira" as const,
  taxType: "preTax" as const,
  startingBalance: 300_000,
  portfolioAccountId: id,
  ownerPersonId: id,
  parentCategory: PERF_CATEGORY_RETIREMENT,
  ownerBirth: { year: 1950 + id, month: 6 },
});
const accounts = [ira("Alex IRA", 1), ira("Sam IRA", 2)];
const keyOf = makeIndKey();
const [alexKey, samKey] = accounts.map(keyOf);
const balances = new Map(accounts.map((a) => [keyOf(a), a.startingBalance]));
const parts = {
  accounts,
  keyOf,
  balances,
  rothBasis: new Map(),
  rothOwners: rothOwnersOf(accounts, keyOf),
};
const slot = {
  category: "ira" as const,
  withdrawal: 30_000,
  traditionalWithdrawal: 30_000,
  rothWithdrawal: 0,
  cappedByAccount: false,
  cappedByTaxType: false,
  remainingNeed: 0,
};

describe("drawFromParts", () => {
  it("draws each pin from its part first, then the rest by balance", () => {
    const drawn = drawFromParts(parts, {
      slots: [slot],
      eligibility: undefined,
      pins: new Map([[alexKey!, 10_000]]),
      year: 2026,
    });
    // $10,000 pinned to Alex; the $20,000 left splits $290,000 : $300,000.
    expect(drawn.decumulationIndWithdrawal.get(alexKey!)).toBeCloseTo(
      10_000 + (20_000 * 290) / 590,
      1,
    );
    expect(drawn.decumulationIndWithdrawal.get(samKey!)).toBeCloseTo(
      (20_000 * 300) / 590,
      1,
    );
    expect(drawn.earlyWithdrawalPenalty.penaltyCost).toBe(0);
  });

  it("draws on copies: the given balances are unchanged", () => {
    const drawn = drawFromParts(parts, {
      slots: [slot],
      eligibility: undefined,
      pins: undefined,
      year: 2026,
    });
    expect(balances.get(alexKey!)).toBe(300_000);
    expect(drawn.ledger.indBalance.get(alexKey!)).toBe(285_000);
  });
});
