import { describe, it, expect } from "vitest";
import { drawStart } from "@/lib/pure/engine/withdrawal-routing/draw-start";
import { makeAccountBalances } from "../../fixtures/engine-fixtures";
import { noHeldRanking } from "../../fixtures/no-held-ledger";
import { readTaxData } from "../../../helpers/tax-data";
import type { WithholdingBracket } from "@/lib/pure/engine/tax-estimation";
import type { RouteBracketInfo } from "@/lib/pure/engine/withdrawal-routing/types";

const y2026 = readTaxData().years["2026"]!;
const singleTable = y2026.withholding.tables.Single!
  .standard as WithholdingBracket[];

/** Single 2026, $20,000 of benefits and nothing else: routing reserves the
 *  12% band (gross ceiling 50,400 + 16,100 = 66,500) for a conversion. */
const bracketInfo: RouteBracketInfo = {
  taxBrackets: singleTable,
  standardDeduction: 16_100,
  rothBracketTarget: 0.12,
  taxableSS: 0,
  filingStatus: "Single",
  ltcgBrackets: {},
  ranking: noHeldRanking(makeAccountBalances(), 2026),
  ssIncome: { gross: 20_000, otherIncome: 0 },
};

describe("drawStart", () => {
  it("the reserved conversion counts the benefits it makes taxable: 49,500 fills the band with 17,000 of them", () => {
    // Pub 915 Worksheet 1: a conversion over 38,705.88 makes 85% × 20,000 =
    // 17,000 taxable, so 66,500 − 17,000 = 49,500 converts; provisional
    // income 49,500 + 10,000 = 59,500. Leaving the benefits out reserves
    // 60,000 at provisional income 10,000.
    const at = drawStart(bracketInfo, 0, {
      incomeCeiling: 66_500,
      sourceLeft: 60_000,
    });
    expect(at.ordinaryIncome).toBe(66_500);
    expect(at.socialSecurity).toEqual({
      gross: 20_000,
      provisionalIncome: 59_500,
    });
  });

  it("the Traditional left caps the reserved conversion", () => {
    // 30,000 converts: provisional 40,000, taxable 4,500 + 85% × 6,000 = 9,600.
    const at = drawStart(bracketInfo, 0, {
      incomeCeiling: 66_500,
      sourceLeft: 30_000,
    });
    expect(at.ordinaryIncome).toBe(39_600);
  });

  it("with no conversion reserved, the benefits are taxed on the income before the draw", () => {
    const at = drawStart(bracketInfo, 0, undefined);
    expect(at.ordinaryIncome).toBe(0);
    expect(at.socialSecurity?.provisionalIncome).toBe(10_000);
  });
});
