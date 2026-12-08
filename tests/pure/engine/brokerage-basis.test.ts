/**
 * Brokerage cost basis per account — seeding, draws and inflows
 * (fictional accounts).
 */
import { describe, it, expect } from "vitest";
import {
  basisOut,
  followDraws,
  followDrawsOnCopies,
  followInflows,
  retirementBrokerageBasisRatio,
  saleForNet,
  seedBrokerageBasis,
  sellAtCost,
  sellSlots,
} from "@/lib/pure/engine/brokerage-basis";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import { distributeWithdrawals } from "@/lib/pure/engine/individual-accounts/withdrawals";
import type { DecumulationSlot } from "@/lib/pure/engine/types";
import type { IndividualAccountInput } from "@/lib/pure/accounts/account-balances.types";
import { withAccountId } from "../fixtures/engine-input";
import { roundToCents } from "@/lib/utils/math";

const indKey = makeIndKey();
const brokerage = (
  name: string,
  startingBalance: number,
  startingBasis?: number,
): IndividualAccountInput =>
  withAccountId({
    name,
    category: "brokerage",
    taxType: "afterTax",
    startingBalance,
    ...(startingBasis != null ? { startingBasis } : {}),
  });

describe("sellAtCost", () => {
  it("a sale takes basis out at average cost and taxes the rest as gain", () => {
    // $40,000 held at $10,000 basis (ratio 0.25): a $4,000 sale returns $1,000 of basis.
    expect(sellAtCost(4000, 0.25)).toEqual({
      basisOut: 1000,
      basisPortion: 1000,
      gainsPortion: 3000,
    });
    expect(basisOut(4000, 0.25)).toBe(1000);
  });

  it("basis above the balance leaves in proportion, and the gain is never below 0", () => {
    // $8,000 held at $10,000 basis (ratio 1.25): selling half takes half the basis.
    expect(sellAtCost(4000, 1.25)).toEqual({
      basisOut: 5000,
      basisPortion: 4000,
      gainsPortion: 0,
    });
  });
});

describe("saleForNet", () => {
  it("the sale leaves the net once its gain is taxed", () => {
    // Half of any sale is gain at 15%: 10,000 ÷ (1 − 0.5 × 0.15) = 10,810.81.
    expect(saleForNet(10_000, 0.5, 0.15)).toBe(10_810.81);
  });

  it("leaves the net, rounding included, at most a cent above the formula", () => {
    // Cent rounding of the basis and the tax can leave the formula's sale a
    // cent short (near 10,028.77 at ratio 0.37, 15%): it then sells a cent more.
    const left = (sale: number, ratio: number, rate: number) =>
      roundToCents(
        sale - roundToCents(sellAtCost(sale, ratio).gainsPortion * rate),
      );
    for (let cents = 1_000_000; cents < 1_040_000; cents += 137) {
      const net = cents / 100;
      for (const [ratio, rate] of [
        [0.37, 0.15],
        [0.81, 0.15],
        [0.5, 0.2],
      ] as const) {
        const sale = saleForNet(net, ratio, rate);
        expect(left(sale, ratio, rate)).toBeGreaterThanOrEqual(net);
        const formula = roundToCents(net / (1 - (1 - ratio) * rate));
        expect(sale).toBeLessThanOrEqual(roundToCents(formula + 0.01));
      }
    }
  });

  it("no gain, basis above the balance included, sells just the net", () => {
    expect(saleForNet(10_000, 1, 0.15)).toBe(10_000);
    expect(saleForNet(10_000, 1.25, 0.15)).toBe(10_000);
  });
});

describe("followDraws and followInflows", () => {
  it("each account gives up basis at its own ratio", () => {
    // A: $30,000 at $12,000 basis (0.4) sells $3,000 → $1,200; B: $10,000 at $10,000 (1.0) sells $1,000 → $1,000.
    const accts = [brokerage("A", 0), brokerage("B", 0)];
    const indBal = new Map([
      [indKey(accts[0]!), 30000],
      [indKey(accts[1]!), 10000],
    ]);
    const basis = new Map([
      [indKey(accts[0]!), 12000],
      [indKey(accts[1]!), 10000],
    ]);
    const result = followDraws(accts, indKey, indBal, basis, () => {
      indBal.set(indKey(accts[0]!), 27000);
      indBal.set(indKey(accts[1]!), 9000);
      return "drawn";
    });
    expect(result).toBe("drawn");
    expect(accts.map((a) => basis.get(indKey(a)))).toEqual([10800, 9000]);
  });

  it("on copies, the accounts' maps hold until the draw lands in them", () => {
    // The same draw as above: A $30,000 at $12,000 sells $3,000, B $10,000 at $10,000 sells $1,000.
    const accts = [brokerage("A", 0), brokerage("B", 0)];
    const [a, b] = accts.map((acct) => indKey(acct)) as [string, string];
    const indBal = new Map([
      [a, 30000],
      [b, 10000],
    ]);
    const basis = new Map([
      [a, 12000],
      [b, 10000],
    ]);
    const drawn = followDrawsOnCopies(accts, indKey, indBal, basis, (copy) => {
      copy.set(a, 27000);
      copy.set(b, 9000);
      return "drawn";
    });
    expect(drawn.result).toBe("drawn");
    expect([...indBal.values(), ...basis.values()]).toEqual([
      30000, 10000, 12000, 10000,
    ]);
    drawn.land();
    expect([...indBal.values(), ...basis.values()]).toEqual([
      27000, 9000, 10800, 9000,
    ]);
  });

  it("money in: each account's rise is its new basis", () => {
    const accts = [brokerage("A", 0), brokerage("B", 0)];
    const indBal = new Map([
      [indKey(accts[0]!), 100],
      [indKey(accts[1]!), 0],
    ]);
    const basis = new Map([
      [indKey(accts[0]!), 50],
      [indKey(accts[1]!), 0],
    ]);
    followInflows(accts, indKey, indBal, basis, () => {
      indBal.set(indKey(accts[0]!), 100.33);
      indBal.set(indKey(accts[1]!), 200.34);
    });
    expect(accts.map((a) => basis.get(indKey(a)))).toEqual([50.33, 200.34]);
  });
});

describe("seedBrokerageBasis", () => {
  it("each account keeps its own basis, a $0 one included", () => {
    const accts = [brokerage("A", 18000, 5000), brokerage("B", 0, 0)];
    const basis = seedBrokerageBasis(accts, indKey, 999999);
    expect(accts.map((a) => basis.get(indKey(a)))).toEqual([5000, 0]);
  });

  it("accounts without a basis share what's left of the aggregate by balance", () => {
    const accts = [
      brokerage("Known", 10000, 4000),
      brokerage("C", 30000),
      brokerage("D", 10000),
    ];
    const basis = seedBrokerageBasis(accts, indKey, 12000);
    // 12,000 − 4,000 known = 8,000 shared 3:1.
    expect(accts.map((a) => basis.get(indKey(a)))).toEqual([4000, 6000, 2000]);
  });

  it("a stated basis above the balance is kept: basis is cost, and a loss leaves it above", () => {
    const accts = [brokerage("A", 1000, 5000)];
    expect(seedBrokerageBasis(accts, indKey, 0).get(indKey(accts[0]!))).toBe(
      5000,
    );
  });

  it("an account holding nothing seeds no basis, whatever it states", () => {
    const accts = [brokerage("A", 0, 2500)];
    expect(seedBrokerageBasis(accts, indKey, 0).get(indKey(accts[0]!))).toBe(0);
  });
});

describe("a retirement draw's sale and the ledger", () => {
  it("the sale's basis at the group ratio is the basis the ledger takes from each account", () => {
    // Retirement brokerages at 1.5 (after a loss) and 0.5: the group ratio is 110,000 ÷ 100,000.
    const loss = brokerage("Loss", 60_000, 90_000);
    const gain = brokerage("Gain", 40_000, 20_000);
    const portfolio = {
      ...brokerage("Taxable", 50_000, 5_000),
      parentCategory: "Portfolio",
    };
    const accts = [loss, gain, portfolio];
    const balances = new Map(accts.map((a) => [indKey(a), a.startingBalance]));
    const basis = seedBrokerageBasis(accts, indKey, 0);
    const ratio = retirementBrokerageBasisRatio(accts, indKey, balances, basis);
    if (ratio === undefined) throw new Error("two Retirement brokerages");
    expect(ratio).toBeCloseTo(1.1, 12);

    const slot: DecumulationSlot = {
      category: "brokerage",
      withdrawal: 10_000,
      rothWithdrawal: 0,
      traditionalWithdrawal: 0,
      cappedByAccount: false,
      cappedByTaxType: false,
      remainingNeed: 0,
    };
    const sale = sellSlots([slot], ratio);
    const before = new Map(basis);
    followDraws(accts, indKey, balances, basis, () =>
      distributeWithdrawals([slot], accts, indKey, balances),
    );
    const taken = accts.map(
      (a) => (before.get(indKey(a)) ?? 0) - (basis.get(indKey(a)) ?? 0),
    );
    // Drawn 6,000 : 4,000 by balance; the Portfolio brokerage gives nothing.
    expect(taken).toEqual([9_000, 2_000, 0]);
    // Within a cent per account: the sale rounds once, the ledger per account.
    expect(Math.abs(sale.basisOut - (taken[0]! + taken[1]!))).toBeLessThan(
      0.02 + 1e-9,
    );
    // One sale nets the loss account's loss against the gain account's gain.
    expect(sale.gainsPortion).toBe(0);
  });
});
