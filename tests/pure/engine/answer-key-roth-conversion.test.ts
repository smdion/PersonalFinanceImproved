/**
 * Answer key, Roth conversions (v0.10.5 overnight batch): the amount that
 * fills a target band (RET-10), the conversion's tax and the year's tax
 * re-priced after it (RET-11). Every expected figure is worked by hand
 * from the publication first, never read from `src/`; the shipped 2026
 * tables are only the input. Invented households only.
 *
 * Citations: IRC 408A(d)(3)(A) (a conversion is gross income in the year
 * converted, so its tax is the year's tax with it less the tax without
 * it); IRC 1 and Rev. Proc. 2025-32 (RP25, 2026) § 4.01 (rate schedules,
 * written out in `tax/answer-key-tax-rates`), § 4.03 (gains: 0% to
 * 98,900 MFJ), § 4.14(1) (standard deduction $32,200 MFJ, $16,100
 * Single); the i1040 (2025) Qualified Dividends and Capital Gain Tax
 * Worksheet; IRC 86 and Pub 915 (2025) Worksheet 1 (taxable Social
 * Security, line numbers kept: base 25,000 Single, line 11 9,000).
 * The size of a conversion is owner design (fill the target band's
 * gross-income top, `incomeCapForMarginalRate`, from the Traditional
 * balance); its tax is law.
 */
import { describe, expect, it } from "vitest";
import { cents } from "../../fixtures/answer-key";
import { yearMagi } from "@/lib/pure/tax/year-income";
import { describeBracketCeilingMath } from "@/lib/pure/advice/report/bracket-target-narrative";
import {
  engineHousehold,
  type KeyHousehold,
} from "../../fixtures/answer-key-household";
import { runOneYear } from "../../fixtures/answer-key";
import { readTaxData } from "../../helpers/tax-data";
import { performRothConversion } from "@/lib/pure/engine/roth-conversion";
import { NO_INCOME_BESIDE } from "@/lib/pure/engine/draw-cost";
import { repriceConversionYear } from "@/lib/pure/engine/projection-year-handlers/conversion-year-reprice";
import { accountBalancesFromTaxBuckets } from "../fixtures/tax-bucket-split";
import type { WithholdingBracket } from "@/lib/pure/engine/tax-estimation";
import type { ConversionSaleYear } from "@/lib/pure/engine/conversion-tax";
import type { LtcgBracketTable } from "@/lib/config/tax-tables";
import { getIrmaaCost } from "@/lib/config/irmaa-tables";
import type {
  AccountBalances,
  TaxBuckets,
} from "@/lib/pure/accounts/account-balances.types";
import type { ProjectionInput } from "@/lib/pure/engine/types";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import { openingTotals } from "@/lib/pure/accounts/opening-totals";
import { initRothBasisState } from "@/lib/pure/accounts/roth-basis-tracking";
import { makeIndividualAccount } from "../fixtures/engine-fixtures";
import {
  conversionParts,
  partsExclusion,
  settleConversion,
  withIrmaaCap,
} from "../fixtures/conversion-parts";

const y2026 = readTaxData().years["2026"]!;
const mfjTable = y2026.withholding.tables.MFJ!.standard as WithholdingBracket[];
const singleTable = y2026.withholding.tables.Single!
  .standard as WithholdingBracket[];
const ltcg2026 = y2026.ltcg!.brackets as LtcgBracketTable;

/** One MFJ 2026 conversion at the 12% target, after `traditional` of
 *  Traditional draws, with the Traditional and brokerage money given, each
 *  in one account; the settled point then gives the tax buckets. */
function convert(c: { traditional: number; preTax: number; afterTax: number }) {
  const balances: TaxBuckets = {
    preTax: c.preTax,
    taxFree: 0,
    hsa: 0,
    afterTax: c.afterTax,
    afterTaxBasis: c.afterTax,
  };
  const accountBalance = accountBalancesFromTaxBuckets(balances);
  const parts = conversionParts(balances, accountBalance);
  const input = {
    enableRothConversions: true,
    taxBrackets: mfjTable,
    taxMultiplier: 1,
    standardDeduction: 32_200,
    rothConversionTarget: 0.12,
    rothBracketTarget: undefined,
    totalTraditionalWithdrawal: c.traditional,
    socialSecurity: { gross: 0, taxable: 0 },
    wages: 0,
    brokerageGainsPortion: 0,
    rothTaxableGrowth: 0,
    filingStatus: "MFJ" as const,
    balances,
    accountBalance,
    nonRetirement: partsExclusion(parts),
    parts,
  };
  const r = performRothConversion(input);
  settleConversion(input);
  return { ...r, balances };
}

describe("answer key: the conversion amount and its tax", () => {
  it("ret/RET10-1 [RET-10] fills the 12% band's top from the Traditional balance", () => {
    // MFJ 2026, Traditional draws 50,000, no other income. The 12% band
    // tops out at taxable 100,800, gross 100,800 + 32,200 = 133,000. Room
    // 133,000 − 50,000 = 83,000; the 500,000 Traditional covers it.
    // Balances after: Traditional 417,000, Roth 83,000.
    const r = convert({
      traditional: 50_000,
      preTax: 500_000,
      afterTax: 50_000,
    });
    cents(
      {
        amount: r.rothConversionAmount,
        preTax: r.balances.preTax,
        roth: r.balances.taxFree,
      },
      { amount: 83_000, preTax: 417_000, roth: 83_000 },
    );
  });

  it("ret/RET10-2 [RET-10] the Traditional balance caps it", () => {
    // Same year, 30,000 of Traditional left: converts 30,000.
    const r = convert({
      traditional: 50_000,
      preTax: 30_000,
      afterTax: 50_000,
    });
    cents(r.rothConversionAmount, 30_000);
  });

  it("ret/RET10-5 [RET-10] a short brokerage converts what its tax can pay, solved across the band edge", () => {
    // Decision D4 (UD-08): the conversion's tax comes from the brokerage,
    // and a short brokerage shrinks the conversion to what it can pay.
    // RET10-1's year (tax without 1,780.00) with 4,300 of brokerage, short
    // of 83,000's 9,820. The year's tax may reach 1,780 + 4,300 = 6,080:
    // the 10% band ends at taxable 24,800 (tax 2,480), so 6,080 − 2,480
    // = 3,600 at 12% = 30,000 more, taxable 54,800, gross 87,000: 37,000
    // (7,000 at 10% + 30,000 at 12% = 4,300.00). The cash covers the exact
    // tax: one cent more adds 0.0012, past the 4,300. Converted 37,000.00,
    // all the brokerage paid.
    const r = convert({
      traditional: 50_000,
      preTax: 500_000,
      afterTax: 4_300,
    });
    cents(
      {
        amount: r.rothConversionAmount,
        tax: r.rothConversionTaxCost,
        brokerage: r.balances.afterTax,
      },
      { amount: 37_000, tax: 4_300, brokerage: 0 },
    );
  });

  it("ret/RET10-6 [RET-10] the shrunk conversion is the largest cent whose exact tax the brokerage covers", () => {
    // RET10-5 with 5,000 of brokerage: 5,000 − 700 (the 10% part) =
    // 4,300 at 12% = 35,833.333…, so 42,833.33 costs 700 + 4,299.9996 =
    // 4,999.9996, charged as 5,000.00; 42,833.34 costs 5,000.0008, past
    // the cash. Converted 42,833.33; the brokerage is left at 0.
    const r = convert({
      traditional: 50_000,
      preTax: 500_000,
      afterTax: 5_000,
    });
    cents(
      {
        amount: r.rothConversionAmount,
        tax: r.rothConversionTaxCost,
        brokerage: r.balances.afterTax,
      },
      { amount: 42_833.33, tax: 5_000, brokerage: 0 },
    );
  });

  it("ret/RET10-7 [RET-10] an IRMAA-capped conversion stops at or under a grown tier's threshold, never half a cent over", () => {
    // A grown threshold keeps its fractions: 206,000 × 1.025³ =
    // 221,839.46875 (invented, MFJ, first tier 1,148.40). The tier starts
    // above it (20 CFR 418.1115(c)), so MAGI may reach 221,839.46 and no
    // more. Traditional draws 180,000: the 24% band's room (255,750) is
    // capped at 221,839.46 − 180,000 = 41,839.46, MAGI 221,839.46, no
    // surcharge two years on. The nearest cent, 41,839.47, would put MAGI
    // over the threshold and charge the whole tier.
    const tiers = [
      { magiThreshold: 221_839.46875, annualSurcharge: 1_148.4 },
      { magiThreshold: 280_000, annualSurcharge: 2_884.8 },
    ];
    const balances: TaxBuckets = {
      preTax: 500_000,
      taxFree: 0,
      hsa: 0,
      afterTax: 500_000,
      afterTaxBasis: 500_000,
    };
    const accountBalance = accountBalancesFromTaxBuckets(balances);
    const parts = conversionParts(balances, accountBalance);
    const r = performRothConversion(
      withIrmaaCap(
        {
          enableRothConversions: true,
          taxBrackets: mfjTable,
          taxMultiplier: 1,
          standardDeduction: 32_200,
          rothConversionTarget: 0.24,
          rothBracketTarget: undefined,
          totalTraditionalWithdrawal: 180_000,
          socialSecurity: { gross: 0, taxable: 0 },
          wages: 0,
          brokerageGainsPortion: 0,
          rothTaxableGrowth: 0,
          filingStatus: "MFJ" as const,
          balances,
          accountBalance,
          nonRetirement: partsExclusion(parts),
          parts,
        },
        { MFJ: tiers },
      ),
    );
    const magi = 180_000 + r.rothConversionAmount;
    cents(
      {
        amount: r.rothConversionAmount,
        magi,
        surcharge: getIrmaaCost(magi, "MFJ", { MFJ: tiers }),
      },
      { amount: 41_839.46, magi: 221_839.46, surcharge: 0 },
    );
  });

  it("ret/RET11-1 [RET-11] the tax is the year's tax with it less without it", () => {
    // RET10-1's year. Without: TI 50,000 − 32,200 = 17,800, 10% = 1,780.
    // With 83,000: TI 133,000 − 32,200 = 100,800: 2,480 + 12% × 76,000 =
    // 11,600. The conversion's tax 11,600 − 1,780 = 9,820.00, paid from
    // the brokerage (all basis): 50,000 − 9,820 = 40,180.
    const r = convert({
      traditional: 50_000,
      preTax: 500_000,
      afterTax: 50_000,
    });
    cents(
      { tax: r.rothConversionTaxCost, brokerage: r.balances.afterTax },
      { tax: 9_820, brokerage: 40_180 },
    );
  });

  it("ret/RET11-2 [RET-11] the conversion pushes the year's gains out of 0%", () => {
    // RET10-1's year plus 40,000 of long-term gains. Before the
    // conversion: ordinary taxable 17,800, the gains stack to 57,800, all
    // under 98,900: 0. After: QDCG worksheet line 1 = 50,000 + 83,000 +
    // 40,000 − 32,200 = 140,800; line 5 (ordinary) 100,800; line 6
    // 98,900; line 7 = min(140,800, 98,900) = 98,900; line 8 = min(line
    // 5, line 7) = 98,900, so line 9 (at 0%) = 0 and the whole 40,000 is
    // at 15%: 6,000.00 (line 13 ≤ 613,700). NIIT: MAGI 173,000 is under
    // 250,000 (IRC 1411(b)): none. The rate at the top of the stack: 15%.
    // The year's own pricing (`priceTax`) is the engine's, so only the
    // gains it's handed are checked here.
    let gainsTax = NaN;
    const r = repriceConversionYear(
      { input: { filingStatus: "MFJ" } } as never,
      {
        ssIncome: 0,
        taxRates: {},
        tables: {
          grownLtcgBrackets: ltcg2026,
          grownTaxBrackets: undefined,
        },
      } as never,
      {
        priced: {
          taxFromSlots: {
            taxCost: 0,
            brokerageTaxCost: 0,
            rothTaxableGrowth: 0,
          },
          priceTax: (_ss: number, brokerageTaxCost: number) => {
            gainsTax = brokerageTaxCost;
            return { taxCost: brokerageTaxCost };
          },
          taxableSS: 0,
          standardDeduction: 32_200,
          cost: { pay: NO_INCOME_BESIDE },
        },
        parts: { actualTaxableIncome: 50_000, brokerageGainsPortion: 40_000 },
        rmd: { totalTraditionalWithdrawal: 50_000 },
        conversion: {
          rothConversionAmount: 83_000,
          taxableSSWithConversion: 0,
          saleGainsOf: () => 0,
        },
      } as never,
    );
    cents(
      { gains: gainsTax, rate: r.postConversionLtcgRate, niit: r.niitAmount },
      { gains: 6_000, rate: 0.15, niit: 0 },
    );
  });
});

describe("answer key: the conversion's tax from a Retirement brokerage part", () => {
  /** The brokerage category's basis. */
  const brokerageBasis = (accountBalance: AccountBalances) => {
    const brokerage = accountBalance.brokerage;
    return brokerage.structure === "basis_tracking" ? brokerage.basis : NaN;
  };
  /** RET10-1's year, the money held in parts: an IRA's Traditional part
   *  (500,000; its Roth part declared at $0) and a Retirement brokerage
   *  part (50,000 at a 20,000 basis). */
  function convertParts() {
    const ira = makeIndividualAccount({
      name: "IRA",
      category: "ira",
      taxType: "preTax",
      startingBalance: 500_000,
      parentCategory: "Retirement",
    });
    const iraRoth = makeIndividualAccount({
      ...ira,
      taxType: "taxFree",
      startingBalance: 0,
    });
    const brokerage = makeIndividualAccount({
      name: "Brokerage",
      category: "brokerage",
      taxType: "afterTax",
      startingBalance: 50_000,
      startingBasis: 20_000,
      parentCategory: "Retirement",
    });
    const parts = [ira, iraRoth, brokerage];
    const indKey = makeIndKey();
    const indBalance = new Map(
      parts.map((p) => [indKey(p), p.startingBalance]),
    );
    const brokBasis = new Map([[indKey(brokerage), 20_000]]);
    const { balances, accountBalance } = openingTotals(parts);
    const none = { "401k": 0, "403b": 0, ira: 0, hsa: 0, brokerage: 0 };
    const input = {
      enableRothConversions: true,
      taxBrackets: mfjTable,
      taxMultiplier: 1,
      standardDeduction: 32_200,
      rothConversionTarget: 0.12,
      rothBracketTarget: undefined,
      totalTraditionalWithdrawal: 50_000,
      socialSecurity: { gross: 0, taxable: 0 },
      wages: 0,
      brokerageGainsPortion: 0,
      rothTaxableGrowth: 0,
      filingStatus: "MFJ" as const,
      balances,
      accountBalance,
      nonRetirement: { total: none, trad: none, roth: none, grandTotal: 0 },
      parts: {
        accounts: parts,
        balances: indBalance,
        keyOf: indKey,
        basis: brokBasis,
        rothBasis: new Map([[indKey(iraRoth), initRothBasisState(null, 2026)]]),
        year: 2026,
      },
    };
    const r = performRothConversion(input);
    settleConversion(input);
    return {
      r,
      balances,
      accountBalance,
      indBalance,
      brokBasis,
      indKey,
      ira,
      iraRoth,
      brokerage,
    };
  }

  it("ret/RET11-4 [ENG-20] the brokerage's basis falls by the part's basis sold, on every track", () => {
    // RET11-1's tax, 9,820, sells 9,820 of the brokerage part at its own
    // basis ratio 20,000 / 50,000 = 0.4 (average cost; IRC 1012): basis out
    // 9,820 × 0.4 = 3,928.00, so the part's basis is 16,072.00. The tax
    // buckets' brokerage basis and the brokerage category's basis are the
    // same money: the settled point gives each the part's 16,072.00.
    const t = convertParts();
    cents(
      {
        part: t.brokBasis.get(t.indKey(t.brokerage))!,
        buckets: t.balances.afterTaxBasis,
        category: brokerageBasis(t.accountBalance),
      },
      { part: 16_072, buckets: 16_072, category: 16_072 },
    );
  });
  it("ret/RET10-4 [ENG-19] the converted money moves from the Traditional part to the same account's Roth part", () => {
    // RET10-1's 83,000 leaves the IRA's Traditional part (500,000 →
    // 417,000) and lands on its own Roth part (0 → 83,000), as the tax
    // buckets move it (IRC 408A(d)(3): the same account's money, taxed).
    const t = convertParts();
    cents(
      {
        traditional: t.indBalance.get(t.indKey(t.ira))!,
        roth: t.indBalance.get(t.indKey(t.iraRoth))!,
      },
      { traditional: 417_000, roth: 83_000 },
    );
  });
});

describe("answer key: a conversion year's gains, line 25", () => {
  // tax/L6 with part of its ordinary income a conversion: 2026 Single,
  // draws 55,550 + conversion 10,000 = 65,550 ordinary before the 16,100
  // deduction, gains 950. L23 stacks the 950 at 15% (142.50); line 24
  // less the ordinary tax is 5,800 − 5,686 = 114 (L6's figures).
  /** The conversion year's re-priced gains tax under a tax multiplier. */
  function repricedGains(taxMultiplier: number): number {
    let gainsTax = NaN;
    repriceConversionYear(
      { input: { filingStatus: "Single" } } as never,
      {
        ssIncome: 0,
        taxRates: { taxMultiplier },
        tables: {
          grownLtcgBrackets: ltcg2026,
          grownTaxBrackets: singleTable,
        },
      } as never,
      {
        priced: {
          taxFromSlots: {
            taxCost: 0,
            brokerageTaxCost: 0,
            rothTaxableGrowth: 0,
          },
          priceTax: (_ss: number, brokerageTaxCost: number) => {
            gainsTax = brokerageTaxCost;
            return { taxCost: brokerageTaxCost };
          },
          taxableSS: 0,
          standardDeduction: 16_100,
          cost: { pay: NO_INCOME_BESIDE },
        },
        parts: { actualTaxableIncome: 55_550, brokerageGainsPortion: 950 },
        rmd: { totalTraditionalWithdrawal: 55_550 },
        conversion: {
          rothConversionAmount: 10_000,
          taxableSSWithConversion: 0,
          saleGainsOf: () => 0,
        },
      } as never,
    );
    return gainsTax;
  }

  it("tax/L6:conversion [TAX-17] the re-priced gains stop at the 12% band's cost: 114", () => {
    // min(142.50, 114) = 114.00.
    cents(repricedGains(1), 114);
  });

  it("tax/L6:conversion-multiplier [TAX-17] a multiplier of 1.5 scales both sides: 171", () => {
    // The multiplier scales all income tax, gains included: the stacked
    // 142.50 × 1.5 = 213.75, line 25's 114 at the scaled ordinary rates
    // 114 × 1.5 = 171.00, so the re-priced gains are 171.00.
    cents(repricedGains(1.5), 171);
  });
});

// ── The conversion and Social Security (IRC 86; Pub 915) ────────────────
// Single, born 1963 (63 in 2026: no 65+ deduction), $20,000 Social
// Security claimed at 63, spending $20,000 (Social Security covers it:
// no draw), a $60,000 Traditional IRA, $20,000 brokerage all basis (pays
// the conversion's tax), conversions on.
// Law: Pub 915 Worksheet 1 with the conversion in line 3 (it is gross
// income, 408A(d)(3)). Before it: L2 10,000, under the 25,000 base, so
// none of the benefits is taxable. With 60,000: L1 20,000; L2 10,000; L3
// 60,000; L8 70,000; L9 25,000; L10 45,000; L11 9,000; L12 36,000; L13
// 9,000; L14 4,500; L15 min(10,000, 4,500) = 4,500; L16 85% × 36,000 =
// 30,600; L17 35,100; L18 85% × 20,000 = 17,000; taxable 17,000. L17
// reaches L18 at L8 = 34,000 + (17,000 − 4,500) / 0.85 = 48,705.88, so
// any conversion over 38,705.88 makes the whole 17,000 taxable.
// Size (owner design): the conversion fills the target band's gross top
// with its own income, the benefits it makes taxable included.

const torpedo: KeyHousehold = {
  status: "Single",
  people: [{ birthYear: 1963, socialSecurity: 20_000 }],
  traditionalIra: 60_000,
  brokerage: { balance: 20_000, basis: 20_000 },
  spending: 20_000,
  endYear: 2027,
};

/** The torpedo household's 2026, converting at `rothConversionTarget`; with
 *  `bracketFilling`, routed by bracket filling to the same target. */
function torpedoYear(rothConversionTarget: number, bracketFilling = false) {
  const base = engineHousehold(torpedo);
  const input: ProjectionInput = {
    ...base,
    // Claimed at 63, so 2026 has the benefit (the fixture claims at 67).
    ssStartAge: 63,
    decumulationDefaults: {
      ...base.decumulationDefaults,
      ...(bracketFilling && { withdrawalRoutingMode: "bracket_filling" }),
      distributionTaxRates: {
        ...base.decumulationDefaults.distributionTaxRates,
        enableRothConversions: true,
        rothConversionTarget,
        ...(bracketFilling && { rothBracketTarget: rothConversionTarget }),
      },
    },
  };
  const r = runOneYear(input, 2026);
  if (r.phase !== "decumulation") throw new Error("2026 isn't retired");
  return r;
}

describe("answer key through the engine: a conversion and Social Security", () => {
  it("ret/RET10-3 [RET-10] at 12%, the conversion and the benefits it makes taxable fill the band: 49,500", () => {
    // The 12% band's gross top is 50,400 + 16,100 = 66,500. A conversion
    // over 38,705.88 adds itself and 17,000 of benefits: 66,500 − 17,000 =
    // 49,500. TI 49,500 + 17,000 − 16,100 = 50,400, the band's top: RP25
    // Single 1,240 + 12% × 38,000 = 5,800.00, all of it the conversion's.
    const r = torpedoYear(0.12);
    cents(
      {
        amount: r.rothConversionAmount,
        taxableSS: r.taxableSS,
        tax: r.taxCost + r.rothConversionTaxCost,
      },
      { amount: 49_500, taxableSS: 17_000, tax: 5_800 },
    );
  });

  it("ret/RET10-3:ceiling [RET-10] routed by bracket filling, the year's bracket sentence states the 66,500 ceiling, not 66,500 + 17,000", () => {
    // Social Security covers the spending, so nothing is drawn: the year
    // converts as RET10-3 and its taxable benefits are 17,000.
    const r = torpedoYear(0.12, true);
    expect(r.taxableSS).toBeCloseTo(17_000, 2);
    const text = describeBracketCeilingMath(0.12, {
      ...r.bracketRoom!,
      standardDeduction: r.standardDeduction,
    });
    expect(text).toMatch(/ceiling sits at about \$66,500\.00 in gross income/);
  });

  it("ret/RET11-3 [RET-11] at 22%, the whole 60,000 converts and is taxed with the 17,000 it makes taxable: 8,110", () => {
    // The 22% band's gross top is 105,700 + 16,100 = 121,800, over 60,000 +
    // 17,000. TI 60,000 + 17,000 − 16,100 = 60,900: RP25 Single 5,800 +
    // 22% × 10,500 = 8,110.00, all of it the conversion's (without it the
    // year has no taxable income). The benefits left out would give 5,020.
    const r = torpedoYear(0.22);
    cents(
      {
        amount: r.rothConversionAmount,
        taxableSS: r.taxableSS,
        tax: r.taxCost + r.rothConversionTaxCost,
      },
      { amount: 60_000, taxableSS: 17_000, tax: 8_110 },
    );
  });

  it("ret/RET11-5 [RET-11] the year's income, which the IRMAA lookback and NIIT read, holds the benefits the conversion made taxable", () => {
    // RET11-3's year: MAGI (20 CFR 418.1010; IRC 1411(d)) = 60,000 +
    // 17,000 = 77,000.
    const r = repriceConversionYear(
      { input: { filingStatus: "Single" } } as never,
      {
        ssIncome: 20_000,
        taxRates: {},
        tables: { grownLtcgBrackets: ltcg2026, grownTaxBrackets: singleTable },
      } as never,
      {
        priced: {
          taxFromSlots: {
            taxCost: 0,
            brokerageTaxCost: 0,
            rothTaxableGrowth: 0,
          },
          priceTax: () => ({ taxCost: 0 }),
          taxableSS: 0,
          standardDeduction: 16_100,
          cost: { pay: NO_INCOME_BESIDE },
        },
        parts: { actualTaxableIncome: 0, brokerageGainsPortion: 0 },
        rmd: { totalTraditionalWithdrawal: 0 },
        conversion: {
          rothConversionAmount: 60_000,
          taxableSSWithConversion: 17_000,
          saleGainsOf: () => 0,
        },
      } as never,
    );
    cents(
      {
        taxable: r.income.socialSecurity.taxable,
        magi: yearMagi(r.income, "irmaa"),
      },
      { taxable: 17_000, magi: 77_000 },
    );
  });

  it("ret/RET11-9 [RET-11] the year's income holds the gains the conversion's tax sale realizes", () => {
    // Single, a 60,000 conversion and no other income. Its 10,000 of tax
    // is sold from a brokerage at 10% basis: 9,000 of gain (IRC 1012,
    // average cost). Realized gains are gross income (IRC 61(a)(3)), so
    // MAGI (20 CFR 418.1010; IRC 1411(d)) = 60,000 + 9,000 = 69,000.
    const r = repriceConversionYear(
      { input: { filingStatus: "Single" } } as never,
      {
        ssIncome: 0,
        taxRates: {},
        tables: { grownLtcgBrackets: ltcg2026, grownTaxBrackets: singleTable },
      } as never,
      {
        priced: {
          taxFromSlots: {
            taxCost: 0,
            brokerageTaxCost: 0,
            rothTaxableGrowth: 0,
          },
          priceTax: () => ({ taxCost: 0 }),
          taxableSS: 0,
          standardDeduction: 16_100,
          cost: { pay: NO_INCOME_BESIDE },
        },
        parts: { actualTaxableIncome: 0, brokerageGainsPortion: 0 },
        rmd: { totalTraditionalWithdrawal: 0 },
        conversion: {
          rothConversionAmount: 60_000,
          rothConversionTaxCost: 10_000,
          taxableSSWithConversion: 0,
          saleGainsOf: (sold: number) => sold * 0.9,
        },
      } as never,
    );
    cents(
      {
        gains: r.income.realizedGains,
        magi: yearMagi(r.income, "irmaa"),
      },
      { gains: 9_000, magi: 69_000 },
    );
  });
});

describe("answer key: the IRMAA cap and the benefits a conversion makes taxable", () => {
  it("ret/RET10-9 [RET-10] the conversion stops where its MAGI, its benefits included, meets the tier: 72,000", () => {
    // Single 2026, $20,000 of benefits, Traditional draws 20,000. Before:
    // Pub 915 L8 30,000, 5,000 over the 25,000 base: taxable 2,500, MAGI
    // 22,500 (20 CFR 418.1010). The first tier starts above 109,000
    // (invented surcharge). Past a 38,705.88 conversion (L8 48,705.88)
    // the whole 17,000 is taxable, so MAGI is 20,000 + C + 17,000 ≤
    // 109,000: C = 72,000. The 22% band's room (121,800 − 22,500 =
    // 99,300, 84,800 of conversion) is larger, so the tier caps it.
    // Tax: without, TI 22,500 − 16,100 = 6,400, 640; with, TI 109,000 −
    // 16,100 = 92,900, 5,800 + 22% × 42,500 = 15,150: 14,510.00.
    const tiers = [{ magiThreshold: 109_000, annualSurcharge: 1_000 }];
    const balances: TaxBuckets = {
      preTax: 500_000,
      taxFree: 0,
      hsa: 0,
      afterTax: 50_000,
      afterTaxBasis: 50_000,
    };
    const accountBalance = accountBalancesFromTaxBuckets(balances);
    const parts = conversionParts(balances, accountBalance);
    const r = performRothConversion(
      withIrmaaCap(
        {
          enableRothConversions: true,
          taxBrackets: singleTable,
          taxMultiplier: 1,
          standardDeduction: 16_100,
          rothConversionTarget: 0.22,
          rothBracketTarget: undefined,
          totalTraditionalWithdrawal: 20_000,
          socialSecurity: { gross: 20_000, taxable: 2_500 },
          wages: 0,
          brokerageGainsPortion: 0,
          rothTaxableGrowth: 0,
          filingStatus: "Single" as const,
          balances,
          accountBalance,
          nonRetirement: partsExclusion(parts),
          parts,
        },
        { Single: tiers },
      ),
    );
    cents(
      {
        amount: r.rothConversionAmount,
        taxableSS: r.taxableSSWithConversion,
        tax: r.rothConversionTaxCost,
        capped: r.rothConversionIrmaaCapped ? 1 : 0,
      },
      { amount: 72_000, taxableSS: 17_000, tax: 14_510, capped: 1 },
    );
  });

  it("ret/RET10-11 [RET-10] the tier counts the benefits the tax sale's gains make taxable: 8,607.91", () => {
    // RET10-9's year (Pub 915: provisional 30,000, taxable 2,500, MAGI
    // 22,500), an invented tier above 40,000, and a brokerage at 10% basis
    // that pays the tax: a sale of X realizes G = 0.9X (IRC 1012). Gains
    // and the conversion both count in provisional income (line 3), and
    // the gains stack under 49,450, at 0%. With provisional P = 30,000 +
    // C + G between 34,000 and 48,705.88, taxable is 4,500 + 0.85(P −
    // 34,000), so MAGI = 20,000 + C + G + taxable = 1.85P − 34,400 ≤
    // 40,000: P ≤ 40,216.22, C + G ≤ 10,216.22. Ordinary income is MAGI
    // less G, TI 23,900 − G (12%); without the conversion TI 6,400, tax
    // 640: X = 1,240 + 12% × (11,500 − G) − 640 = 1,980 − 0.108X, X =
    // 1,980 / 1.108 = 1,787.00, G = 1,608.30, C = 8,607.92 less a cent
    // (8,607.92 puts MAGI 3 cents over): 8,607.91, MAGI 39,999.99, taxable
    // 9,783.78. On the conversion alone the cap would be 10,216.21.
    const tiers = [{ magiThreshold: 40_000, annualSurcharge: 1_000 }];
    const balances: TaxBuckets = {
      preTax: 500_000,
      taxFree: 0,
      hsa: 0,
      afterTax: 50_000,
      afterTaxBasis: 5_000,
    };
    const accountBalance = accountBalancesFromTaxBuckets(balances);
    const parts = conversionParts(balances, accountBalance);
    const saleGainsOf = (sold: number) => Math.round(sold * 90) / 100;
    // At 0% on the gains, the whole tax is the ordinary tax with the
    // sale's benefits: the least sale (in cents) that pays it, from the tax
    // alone up; the exact tax at that sale is returned.
    const toCents = (x: number) => Math.round(x * 100) / 100;
    const tax = (_conversion: number, withSale: ConversionSaleYear) => {
      let sold = toCents(withSale(0).exactOrdinaryTax);
      let exact = withSale(saleGainsOf(sold)).exactOrdinaryTax;
      while (toCents(exact) !== sold) {
        sold = toCents(exact);
        exact = withSale(saleGainsOf(sold)).exactOrdinaryTax;
      }
      return exact;
    };
    const r = performRothConversion({
      ...withIrmaaCap(
        {
          enableRothConversions: true,
          taxBrackets: singleTable,
          taxMultiplier: 1,
          standardDeduction: 16_100,
          rothConversionTarget: 0.22,
          rothBracketTarget: undefined,
          totalTraditionalWithdrawal: 20_000,
          socialSecurity: { gross: 20_000, taxable: 2_500 },
          wages: 0,
          brokerageGainsPortion: 0,
          rothTaxableGrowth: 0,
          filingStatus: "Single" as const,
          balances,
          accountBalance,
          nonRetirement: partsExclusion(parts),
          parts,
        },
        { Single: tiers },
      ),
      taxTerms: { tax, saleGainsOf },
    });
    cents(
      {
        amount: r.rothConversionAmount,
        tax: r.rothConversionTaxCost,
        taxableSS: r.taxableSSWithConversion,
        capped: r.rothConversionIrmaaCapped ? 1 : 0,
      },
      { amount: 8_607.91, tax: 1_787, taxableSS: 9_783.78, capped: 1 },
    );
  });
});

// ── The IRMAA-aware cap and who is on Medicare two years on ─────────────
// Premium year N reads tax year N − 2 (42 USC 1395r(i)(4)(B)(i); 20 CFR
// 418.1135) and only an enrollee pays it (1395r(i)(1)), so a 2026
// conversion can raise a premium only for someone 65 by 2028. Single, no
// Social Security, spending 54,980: W = 60,000 of Traditional draws (TI
// 60,000 − 16,100 = 43,900; 1,240 + 12% × 31,500 = 5,020), a 1,000,000
// Traditional IRA, a 500,000 brokerage all basis to pay the conversion's
// tax, conversions on at 22%, IRMAA-aware. The 22% band's gross top is
// 105,700 + 16,100 = 121,800: 61,800 of room. The 2026 individual first
// tier starts above 109,000 (CMS26).

function cappedYear(
  birthYear: number,
  couple?: { spouseBirthYear: number; spending: number },
  brokerageBasis = 500_000,
) {
  const base = engineHousehold({
    status: couple ? "MFJ" : "Single",
    people: couple
      ? [{ birthYear }, { birthYear: couple.spouseBirthYear }]
      : [{ birthYear }],
    traditionalIra: 1_000_000,
    brokerage: { balance: 500_000, basis: brokerageBasis },
    spending: couple?.spending ?? 54_980,
    endYear: 2027,
  });
  const input: ProjectionInput = {
    ...base,
    irmaaAwareRothConversions: true,
    decumulationDefaults: {
      ...base.decumulationDefaults,
      distributionTaxRates: {
        ...base.decumulationDefaults.distributionTaxRates,
        enableRothConversions: true,
        rothConversionTarget: 0.22,
      },
    },
  };
  const r = runOneYear(input, 2026);
  if (r.phase !== "decumulation") throw new Error("2026 isn't retired");
  return {
    w: r.totalWithdrawal,
    converted: r.rothConversionAmount,
    tax: r.rothConversionTaxCost,
  };
}

describe("answer key through the engine: the IRMAA cap and Medicare two years on", () => {
  it("ret/RET10-8 [RET-10] 63 in 2026, 65 in 2028: the conversion stops at the first tier, 109,000 − 60,000 = 49,000", () => {
    cents(cappedYear(1963), { w: 60_000, converted: 49_000 }, 1);
  });

  it("ret/RET10-8:62 [RET-10] 62 in 2026, 64 in 2028: no premium reads 2026, so the band's 61,800 converts", () => {
    cents(cappedYear(1964), { w: 60_000, converted: 61_800 }, 1);
  });

  it("ret/RET10-8:couple [RET-10] MFJ, born 1963 and 1970: one spouse on Medicare in 2028 is enough, the conversion stops at 218,000 − 150,000 = 68,000", () => {
    // Both under 65 in 2026: deductions 32,200. Spending 134,660: W =
    // 150,000 (TI 117,800; 2,480 + 12% × 76,000 + 22% × 17,000 = 15,340).
    // The 22% band's gross top is 211,400 + 32,200 = 243,600 (93,600 of
    // room); the joint first tier starts above 218,000, and the spouse
    // born 1963 is 65 in 2028, so the cap holds.
    cents(
      cappedYear(1963, { spouseBirthYear: 1970, spending: 134_660 }),
      { w: 150_000, converted: 68_000 },
      1,
    );
  });

  it("ret/RET10-10 [RET-10] the gains the conversion's tax sale realizes count toward the tier: 40,423.33 converts, MAGI 109,000.00", () => {
    // RET10-8's household with 50,000 of basis in the 500,000 brokerage:
    // a sale of X realizes 0.9X of gain (IRC 1012, average cost), and
    // realized gains are in MAGI (20 CFR 418.1010; IRC 62(a)(3)). For C
    // over 6,500, the ordinary TI 43,900 + C is in the 22% band: tax
    // 0.22C − 650. The gains stack above 49,450, at 15% (RP25 § 4.03,
    // Single), and MAGI stays under NIIT's 200,000. The sale pays its own
    // tax: X = 0.22C − 650 + 0.15 × 0.9X, so X = (0.22C − 650) / 0.865.
    // MAGI 60,000 + C + 0.9X ≤ 109,000: 0.865C + 0.198C − 585 = 42,385,
    // C = 42,970 / 1.063 = 40,423.33 (40,423.34 is a cent over). Its
    // ordinary tax 8,243.13, X = 8,243.13 / 0.865 = 9,529.63, gain
    // 8,576.67, MAGI 60,000 + 40,423.33 + 8,576.67 = 109,000.00. The cap
    // on the conversion alone, 49,000, sells 11,710.98 (gain 10,539.88),
    // and MAGI 119,539.88 is in the tier.
    cents(cappedYear(1963, undefined, 50_000), {
      w: 60_000,
      converted: 40_423.33,
      tax: 9_529.63,
    });
  });
});

// ── The conversion's tax sale and the benefits it makes taxable ─────────
// Single 2026, born 1963, 20,000 of Social Security, no spending (nothing
// is drawn), a Traditional IRA and a 500,000 brokerage holding 50,000 of
// basis, conversions on at 10%. The 10% band's gross top is 12,400 +
// 16,100 = 28,500. A sale of X realizes G = 0.9X (IRC 1012), and the gains
// stack under 49,450, at 0%; MAGI is under 200,000: no NIIT.

function saleYear(traditionalIra: number) {
  const base = engineHousehold({
    status: "Single",
    people: [{ birthYear: 1963, socialSecurity: 20_000 }],
    traditionalIra,
    brokerage: { balance: 500_000, basis: 50_000 },
    spending: 0,
    endYear: 2026,
  });
  const d = base.decumulationDefaults;
  const r = runOneYear(
    {
      ...base,
      // Claimed at 63, so 2026 has the benefit (the fixture claims at 67).
      ssStartAge: 63,
      decumulationDefaults: {
        ...d,
        distributionTaxRates: {
          ...d.distributionTaxRates,
          enableRothConversions: true,
          rothConversionTarget: 0.1,
        },
      },
    },
    2026,
  );
  if (r.phase !== "decumulation") throw new Error("2026 isn't retired");
  return {
    w: r.totalWithdrawal,
    converted: r.rothConversionAmount,
    tax: r.rothConversionTaxCost,
    taxableSS: r.taxableSS,
  };
}

describe("answer key through the engine: the tax sale's gains and taxable benefits", () => {
  it("ret/RET11-8 [RET-10] the band holds the conversion and the benefits it and its tax sale's gains make taxable: 23,487.24", () => {
    // A 1,000,000 IRA. Pub 915: provisional income P = 10,000 + C + G;
    // above 34,000, taxable is 4,500 + 0.85(P − 34,000). The ordinary
    // income added, C + taxable, fills the band: C + 0.85(C + G) − 15,900
    // = 28,500. At the band's top TI is 12,400, tax 1,240, all the
    // conversion's, and the gains cost 0: X = 1,240, G = 1,116. So 1.85C
    // = 44,400 − 948.60, C = 23,487.24 (23,487.25 is a cent over), taxable
    // 4,500 + 0.85 × 603.24 = 5,012.75. Sized on the conversion's own
    // benefits, C = 24,000 left 1,044.49 of benefits taxed at 12%.
    cents(saleYear(1_000_000), {
      w: 0,
      converted: 23_487.24,
      tax: 1_240,
      taxableSS: 5_012.75,
    });
  });

  it("ret/RET11-10 [RET-11] the sale's gains raise provisional income, and the benefits they make taxable are the conversion's tax", () => {
    // A 20,000 IRA: it all converts, under the band. P = 30,000 + G, in
    // the 50% tier: taxable 2,500 + 0.5G; TI 22,500 + 0.5G − 16,100, at
    // 10%: X = 640 + 0.1 × 0.5 × 0.9X = 640 + 0.045X, X = 640 / 0.955 =
    // 670.157…: the least sale in cents that pays its own tax is 670.16
    // (gain 603.14, taxable 2,500 + 301.57 = 2,801.57). The conversion's
    // own benefits alone would price 640.
    cents(saleYear(20_000), {
      w: 0,
      converted: 20_000,
      tax: 670.16,
      taxableSS: 2_801.57,
    });
  });
});
