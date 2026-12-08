/**
 * Every overflow-target (basis-tracked) category's draw has its gain priced.
 * The engine keeps one after-tax bucket, so each such category sells at the
 * shared basis ratio; the year's tax prices the sum of their draws, and the
 * year's slots each carry their share of its basis and gain.
 */
import { describe, it, expect } from "vitest";
import { computeTaxFromSlots } from "@/lib/pure/engine/tax-estimation";
import { calculateProjection } from "@/lib/pure/engine";
import { sellSlots } from "@/lib/pure/engine/brokerage-basis";
import { shippedTaxTables } from "../../helpers/tax-data";
import type { DecumulationSlot } from "@/lib/pure/engine/types";
import {
  SYNTHETIC_CATEGORY,
  twoYearHousehold,
  withSyntheticCategory,
} from "../../fixtures/synthetic-category";

function slot(category: string, withdrawal: number): DecumulationSlot {
  const s: DecumulationSlot = {
    category: "brokerage",
    withdrawal,
    rothWithdrawal: 0,
    traditionalWithdrawal: 0,
    cappedByAccount: false,
    cappedByTaxType: false,
    remainingNeed: 0,
  };
  Reflect.set(s, "category", category);
  return s;
}

describe("a second overflow-target category", () => {
  it("both categories' draws have their gain priced at the shared basis ratio", () => {
    withSyntheticCategory(() => {
      const slots = [
        slot("brokerage", 10_000),
        slot(SYNTHETIC_CATEGORY, 10_000),
      ];
      const result = computeTaxFromSlots({
        rothTaxableGrowth: 0,
        penaltyCost: 0,
        slots,
        taxableSS: 0,
        // 40% of any after-tax sale is basis: $20,000 sold -> $8,000 basis, $12,000 gain.
        balances: { afterTax: 100_000, afterTaxBasis: 40_000 },
        taxRates: {
          traditionalFallbackRate: 0.15,
          roth: 0,
          hsa: 0,
          brokerage: 0.15,
          ltcgBrackets: shippedTaxTables().ltcgBrackets,
        },
        filingStatus: null,
      });
      expect(result.brokerageWithdrawal).toBe(20_000);
      expect(result.brokerageBasisPortion).toBe(8_000);
      expect(result.brokerageGainsPortion).toBe(12_000);
      expect(result.brokerageTaxCost).toBe(1_800);
      expect(result.taxCost).toBe(1_800);
      // The sale comes back shared by slot; the slots themselves are left as routed.
      expect(
        result.sale.map(({ slot: s, ...share }) => [s.category, share]),
      ).toEqual([
        ["brokerage", { basisPortion: 4_000, gainsPortion: 6_000 }],
        [SYNTHETIC_CATEGORY, { basisPortion: 4_000, gainsPortion: 6_000 }],
      ]);
      expect(result.sale.map((share) => share.slot)).toEqual(slots);
      expect(slots.some((s) => s.basisPortion !== undefined)).toBe(false);
    });
  });

  it("no after-tax money means no sale, and no slot shares one", () => {
    const result = computeTaxFromSlots({
      rothTaxableGrowth: 0,
      penaltyCost: 0,
      slots: [slot("brokerage", 10_000)],
      taxableSS: 0,
      balances: { afterTax: 0, afterTaxBasis: 0 },
      taxRates: {
        traditionalFallbackRate: 0.15,
        roth: 0,
        hsa: 0,
        brokerage: 0.15,
        ltcgBrackets: shippedTaxTables().ltcgBrackets,
      },
      filingStatus: null,
    });
    expect(result.brokerageWithdrawal).toBe(10_000);
    expect(result.sale).toEqual([]);
  });

  it("a sale's basis and gain are shared by withdrawal, and the parts sum to the sale", () => {
    const slots = [
      slot("brokerage", 100),
      slot("brokerage", 0),
      slot(SYNTHETIC_CATEGORY, 200),
    ];
    // $300 sold at a third basis: $100 basis, $200 gain; the $0 slot takes no share.
    const sale = sellSlots(slots, 1 / 3);
    expect([sale.basisPortion, sale.gainsPortion]).toEqual([100, 200]);
    const [first, second, more] = sale.shares;
    expect(more).toBeUndefined();
    expect(first?.slot).toBe(slots[0]);
    expect([first?.basisPortion, first?.gainsPortion]).toEqual([33.33, 66.67]);
    expect(second?.slot).toBe(slots[2]);
    expect(second?.basisPortion).toBeCloseTo(66.67, 9);
    expect(second?.gainsPortion).toBeCloseTo(133.33, 9);
  });

  it("a retired year drawing from both categories gives each its share of the sale's basis and gain", () => {
    const year = withSyntheticCategory(() => {
      const input = twoYearHousehold();
      // $250,000 in each category, half of it basis; the draw is split evenly.
      const individualAccounts = input.individualAccounts.map((ia) =>
        String(ia.category) === SYNTHETIC_CATEGORY ||
        ia.category === "brokerage"
          ? { ...ia, startingBalance: 250_000, startingBasis: 125_000 }
          : ia,
      );
      const splits = { ...input.decumulationDefaults.withdrawalSplits };
      Reflect.set(splits, SYNTHETIC_CATEGORY, 0.5);
      splits.brokerage = 0.5;
      return calculateProjection({
        ...input,
        individualAccounts,
        decumulationDefaults: {
          ...input.decumulationDefaults,
          withdrawalRoutingMode: "percentage",
          withdrawalSplits: splits,
        },
      }).projectionByYear.find((y) => y.year === 2027);
    });
    if (year?.phase !== "decumulation") throw new Error("2027 is retired");
    const drawn = year.slots.filter((s) => s.withdrawal > 0);
    expect(drawn.map((s) => s.category).sort()).toEqual(
      ["brokerage", SYNTHETIC_CATEGORY].sort(),
    );
    // One after-tax bucket: each slot sells at the same gain ratio.
    const [first, second] = drawn.map((s) => ({
      gainRatio: (s.gainsPortion ?? 0) / s.withdrawal,
      sold: (s.basisPortion ?? 0) + (s.gainsPortion ?? 0),
      withdrawal: s.withdrawal,
    }));
    expect(first?.gainRatio).toBeGreaterThan(0);
    expect(second?.gainRatio).toBeCloseTo(first?.gainRatio ?? 0, 4);
    for (const s of [first, second])
      expect(s?.sold).toBeCloseTo(s?.withdrawal ?? 0, 2);
  });
});
