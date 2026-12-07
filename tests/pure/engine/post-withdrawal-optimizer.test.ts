import { describe, it, expect } from "vitest";
import { performRothConversion } from "@/lib/pure/engine/roth-conversion";
import { checkIrmaa } from "@/lib/pure/engine/irmaa-check";
import { checkAca } from "@/lib/pure/engine/aca-check";
import { checkHouseholdIrmaa } from "@/lib/pure/engine/household-irmaa";
import type { RothConversionInput } from "@/lib/pure/engine/roth-conversion";
import type { IrmaaInput } from "@/lib/pure/engine/irmaa-check";
import type { AcaInput } from "@/lib/pure/engine/aca-check";
import {
  makeTaxBuckets,
  makeAccountBalances,
  makeIndividualAccount,
  TEST_BRACKETS,
  makeAccumulationDefaults,
} from "../fixtures/engine-fixtures";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import { declareOpeningParts } from "@/lib/pure/engine/opening-state";
import { openingTotals } from "@/lib/pure/accounts/opening-totals";
import { initRothBasisState } from "@/lib/pure/accounts/roth-basis-tracking";
import type { IndividualAccountInput } from "@/lib/pure/accounts/account-balances.types";
import { shippedTaxTables } from "../../helpers/tax-data";
import {
  conversionParts,
  partsExclusion,
  settleConversion,
  withIrmaaCap,
} from "../fixtures/conversion-parts";

/** No lump sums or other flows reach a slice the parts don't cover. */
const NO_FLOWS = {
  accumulationDefaults: makeAccumulationDefaults({ contributionRate: 0 }),
  employerMatchRateByCategory: {
    "401k": 0,
    "403b": 0,
    hsa: 0,
    ira: 0,
    brokerage: 0,
  },
  accumulationOverrides: [],
  decumulationOverrides: [],
};

// ---------------------------------------------------------------------------
// performRothConversion
// ---------------------------------------------------------------------------

/** Benefits already 85% taxable (IRC 86(a)(2)), so a conversion makes no
 *  more of them taxable. */
const fullyTaxedBenefits = (taxable: number) => ({
  gross: Math.round((taxable / 0.85) * 100) / 100,
  taxable,
});

/** A conversion's input; with no `parts` given, one Retirement-parented
 *  account per bucket's money (`conversionParts`). `irmaaCap` turns the IRMAA
 *  cap on under the shipped brackets, reading the input's own streams. */
function makeRothInput({
  irmaaCap = false,
  ...overrides
}: Partial<RothConversionInput> & {
  irmaaCap?: boolean;
} = {}): RothConversionInput {
  const balances = overrides.balances ?? makeTaxBuckets();
  const accountBalance = overrides.accountBalance ?? makeAccountBalances();
  const parts = overrides.parts ?? conversionParts(balances, accountBalance);
  const input: RothConversionInput = {
    parts,
    nonRetirement: partsExclusion(parts),
    enableRothConversions: true,
    taxBrackets: TEST_BRACKETS,
    taxMultiplier: 1.0,
    rothConversionTarget: undefined,
    rothBracketTarget: 0.22, // fill up to 22% bracket (cap at 96175)
    totalTraditionalWithdrawal: 40000,
    socialSecurity: fullyTaxedBenefits(10000),
    wages: 0,
    rothTaxableGrowth: 0,
    brokerageGainsPortion: 5000,
    filingStatus: "MFJ",
    ...overrides,
    balances,
    accountBalance,
  };
  return irmaaCap
    ? withIrmaaCap(input, shippedTaxTables().irmaaBrackets)
    : input;
}

describe("performRothConversion", () => {
  it("the tax sells the brokerage account at its own cost, and the settled point gives the aggregate and the category that basis", () => {
    // $100,000 held at $150,000 cost (ratio 1.5): each $1 of tax takes $1.50 of basis.
    const balances = makeTaxBuckets({
      afterTax: 100000,
      afterTaxBasis: 150000,
    });
    const accountBalance = makeAccountBalances({
      afterTax: 100000,
      afterTaxBasis: 150000,
    });
    const input = makeRothInput({ balances, accountBalance });
    const tax = performRothConversion(input).rothConversionTaxCost;
    settleConversion(input);
    expect(tax).toBeGreaterThan(0);
    const basis = Math.round((150000 - tax * 1.5) * 100) / 100;
    expect(balances.afterTaxBasis).toBe(basis);
    expect(accountBalance.brokerage).toMatchObject({ basis });
  });

  it("returns zero when disabled", () => {
    const result = performRothConversion(
      makeRothInput({ enableRothConversions: false }),
    );
    expect(result.rothConversionAmount).toBe(0);
    expect(result.rothConversionTaxCost).toBe(0);
  });

  it("returns zero when taxBrackets are null or empty", () => {
    expect(
      performRothConversion(makeRothInput({ taxBrackets: null }))
        .rothConversionAmount,
    ).toBe(0);
    expect(
      performRothConversion(makeRothInput({ taxBrackets: [] }))
        .rothConversionAmount,
    ).toBe(0);
  });

  it("returns zero when no Traditional balance available", () => {
    const result = performRothConversion(
      makeRothInput({ balances: makeTaxBuckets({ preTax: 0 }) }),
    );
    expect(result.rothConversionAmount).toBe(0);
  });

  it("returns zero when rothConversionTarget is explicitly 0", () => {
    const result = performRothConversion(
      makeRothInput({ rothConversionTarget: 0 }),
    );
    expect(result.rothConversionAmount).toBe(0);
  });

  it("returns zero when both targets are undefined", () => {
    const result = performRothConversion(
      makeRothInput({
        rothConversionTarget: undefined,
        rothBracketTarget: undefined,
      }),
    );
    expect(result.rothConversionAmount).toBe(0);
  });

  it("converts up to bracket cap minus taxable income", () => {
    // incomeCapForMarginalRate(0.22) = 201550 (first bracket with rate > 0.22 is 24% at 201550)
    // yearTaxableIncome = 40000 + 10000 = 50000
    // conversionRoom = 201550 - 50000 = 151550
    // preTax balance = 500000 (default), so capped at conversionRoom
    const balances = makeTaxBuckets();
    const accountBalance = makeAccountBalances();
    const input = makeRothInput({ balances, accountBalance });
    const result = performRothConversion(input);
    settleConversion(input);
    expect(result.rothConversionAmount).toBeCloseTo(151550, 0);
    expect(result.rothConversionTaxCost).toBeGreaterThan(0);
    // Traditional balance should decrease
    expect(balances.preTax).toBeCloseTo(500000 - 151550, 0);
    // Roth balance should increase
    expect(balances.taxFree).toBeCloseTo(200000 + 151550, 0);
    // Brokerage should decrease by tax cost
    expect(balances.afterTax).toBeLessThan(300000);
  });

  it("includes rothTaxableGrowth in yearTaxableIncome, shrinking conversionRoom by exactly that amount", () => {
    // Same setup as the previous test, but with a real non-qualified Roth
    // growth draw this year. Before this fix, yearTaxableIncome silently
    // dropped rothTaxableGrowth (exactly the bug actualTaxableIncome's own
    // docblock, tax-estimation.ts, was added to prevent), overstating
    // conversionRoom by the full $20,000.
    const balances = makeTaxBuckets();
    const accountBalance = makeAccountBalances();
    const result = performRothConversion(
      makeRothInput({ balances, accountBalance, rothTaxableGrowth: 20000 }),
    );
    // conversionRoom = 201550 - (40000 + 10000 + 20000) = 131550
    expect(result.rothConversionAmount).toBeCloseTo(131550, 0);
  });

  it("caps conversion at available Traditional balance", () => {
    // Only 5000 in Traditional
    const balances = makeTaxBuckets({ preTax: 5000 });
    const accountBalance = makeAccountBalances({ preTax: 5000 });
    const result = performRothConversion(
      makeRothInput({ balances, accountBalance }),
    );
    expect(result.rothConversionAmount).toBe(5000);
  });

  it("returns zero when no conversion room (taxable income already at cap)", () => {
    // incomeCapForMarginalRate(0.22) = 201550
    // taxable income = 191550 + 10000 = 201550 (at bracket cap)
    const result = performRothConversion(
      makeRothInput({
        totalTraditionalWithdrawal: 191550,
        socialSecurity: fullyTaxedBenefits(10000),
      }),
    );
    expect(result.rothConversionAmount).toBe(0);
  });

  it("shrinks the conversion to what the brokerage can pay the tax of (CV1)", () => {
    // $1 of brokerage can't pay the ~46,175 conversion's tax; income
    // 50,000 sits in the 12% band, so $1 pays the largest cent whose exact
    // tax is ≤ $1.00: 8.33 (0.9996, charged $1.00; 8.34 costs 1.0008).
    const balances = makeTaxBuckets({ afterTax: 1, afterTaxBasis: 0 });
    const accountBalance = makeAccountBalances({
      afterTax: 1,
      afterTaxBasis: 0,
    });
    const input = makeRothInput({ balances, accountBalance });
    const result = performRothConversion(input);
    settleConversion(input);
    expect(result.rothConversionAmount).toBe(8.33);
    expect(result.rothConversionTaxCost).toBe(1);
    expect(balances.afterTax).toBe(0);
  });

  it("with an empty brokerage still converts the room that costs no tax (CV1), its $0 tax taken from nothing", () => {
    // No income: the 32,200 deduction is room the conversion pays no tax on,
    // so its $0 tax comes from the empty brokerage part without a throw.
    const balances = makeTaxBuckets({ afterTax: 0, afterTaxBasis: 0 });
    const accountBalance = makeAccountBalances({
      afterTax: 0,
      afterTaxBasis: 0,
    });
    const input = makeRothInput({
      balances,
      accountBalance,
      totalTraditionalWithdrawal: 0,
      socialSecurity: { gross: 0, taxable: 0 },
      brokerageGainsPortion: 0,
      standardDeduction: 32200,
    });
    const result = performRothConversion(input);
    expect(result.rothConversionAmount).toBeGreaterThan(0);
    expect(result.rothConversionTaxCost).toBe(0);
  });

  it("prefers rothConversionTarget over rothBracketTarget", () => {
    // rothConversionTarget = 0.12 → bracket cap at 96175 (12% → next bracket is 22% at 96175)
    // rothBracketTarget = 0.32 → bracket cap at 383325
    const balances1 = makeTaxBuckets();
    const acctBal1 = makeAccountBalances();
    const r1 = performRothConversion(
      makeRothInput({
        rothConversionTarget: 0.12,
        rothBracketTarget: 0.32,
        balances: balances1,
        accountBalance: acctBal1,
      }),
    );
    const balances2 = makeTaxBuckets();
    const acctBal2 = makeAccountBalances();
    const r2 = performRothConversion(
      makeRothInput({
        rothConversionTarget: undefined,
        rothBracketTarget: 0.32,
        balances: balances2,
        accountBalance: acctBal2,
      }),
    );
    // With lower target (0.12), conversion should be smaller
    expect(r1.rothConversionAmount).toBeLessThan(r2.rothConversionAmount);
  });

  it("applies IRMAA-aware cap when enabled", () => {
    // IRMAA MFJ first cliff = 218000 (CMS 2026: the first joint tier is
    // MAGI greater than 218,000)
    // MAGI without conversion = 40000 + 5000 + 10000 = 55000
    // Max conversion for cliff = 218000 - 55000 = 163000
    // Normal conversion room = 96175 - 50000 = 46175
    // Since 46175 < 163000, IRMAA cap doesn't reduce it here.
    // To test IRMAA actually capping, use higher income:
    const balances = makeTaxBuckets();
    const accountBalance = makeAccountBalances();
    const result = performRothConversion(
      makeRothInput({
        irmaaCap: true,
        totalTraditionalWithdrawal: 162000,
        socialSecurity: fullyTaxedBenefits(10000),
        brokerageGainsPortion: 40000,
        // MAGI without conversion = 162000 + 40000 + 10000 = 212000
        // Next IRMAA cliff = 218000 (CMS 2026, MFJ)
        // Max conversion for cliff = 6000
        // bracket cap for 0.22 = 96175
        // yearTaxableIncome = 160000
        // conversionRoom = max(0, 96175 - 160000) = 0 → no conversion room anyway
        // Use higher bracket target:
        rothBracketTarget: 0.35, // cap at 457525
        balances,
        accountBalance,
      }),
    );
    // Without IRMAA: conversionRoom = 457525 - 160000 = 297525 (capped at preTax 500000)
    // With IRMAA: max = 218000 - 212000 = 6000, exactly (a bound alone
    // passed with no conversion at all; retirement audit, weak tests)
    expect(result.rothConversionAmount).toBe(6000);
  });

  it("flags rothConversionIrmaaCapped when the IRMAA clamp actually bites", () => {
    const result = performRothConversion(
      makeRothInput({
        irmaaCap: true,
        totalTraditionalWithdrawal: 162000,
        socialSecurity: fullyTaxedBenefits(10000),
        brokerageGainsPortion: 40000, // MAGI w/o conversion = 212000
        rothBracketTarget: 0.35, // bracket cap far above the next cliff (218000)
      }),
    );
    // The conversion was clamped to the cliff headroom, 218000 - 212000 =
    // 6000 exactly, and the engine records that it did so.
    expect(result.rothConversionIrmaaCapped).toBe(true);
    expect(result.rothConversionAmount).toBe(6000);
  });

  it("reads the IRMAA-cap MAGI to the cent, whatever the term order (exactly at the cliff)", () => {
    // Traditional + gains + taxable SS + Roth growth is 218,000.00 to the
    // cent (218000.00000000003 or 218000 by term order): exactly the first
    // MFJ tier's edge, with no room above it, so the conversion is $0.
    const result = performRothConversion(
      makeRothInput({
        irmaaCap: true,
        totalTraditionalWithdrawal: 50944.48,
        brokerageGainsPortion: 49494.23,
        socialSecurity: fullyTaxedBenefits(105244.31),
        rothTaxableGrowth: 12316.98,
        rothBracketTarget: 0.35,
      }),
    );
    expect(result.rothConversionAmount).toBe(0);
    expect(result.rothConversionIrmaaCapped).toBe(true);
  });

  it("leaves rothConversionIrmaaCapped unset when IRMAA awareness is off", () => {
    // Same capping-scale inputs as the test above, but the
    // IRMAA cap is off — the flag must not
    // appear (and the conversion is free to fill the bracket).
    const result = performRothConversion(
      makeRothInput({
        irmaaCap: false,
        totalTraditionalWithdrawal: 150000,
        socialSecurity: fullyTaxedBenefits(10000),
        brokerageGainsPortion: 40000,
        rothBracketTarget: 0.35,
      }),
    );
    expect(result.rothConversionAmount).toBeGreaterThan(6000);
    expect(result.rothConversionIrmaaCapped).toBeUndefined();
  });

  it("applies tax multiplier to tax cost calculation", () => {
    const balances1 = makeTaxBuckets();
    const acctBal1 = makeAccountBalances();
    const r1 = performRothConversion(
      makeRothInput({
        taxMultiplier: 1.0,
        balances: balances1,
        accountBalance: acctBal1,
      }),
    );
    const balances2 = makeTaxBuckets();
    const acctBal2 = makeAccountBalances();
    const r2 = performRothConversion(
      makeRothInput({
        taxMultiplier: 1.5,
        balances: balances2,
        accountBalance: acctBal2,
      }),
    );
    // Same conversion amount (bracket cap is the same), but higher tax cost
    expect(r1.rothConversionAmount).toBe(r2.rothConversionAmount);
    expect(r2.rothConversionTaxCost).toBeGreaterThan(r1.rothConversionTaxCost);
  });
});

// ---------------------------------------------------------------------------
// checkIrmaa
// ---------------------------------------------------------------------------

function makeIrmaaInput(overrides: Partial<IrmaaInput> = {}): IrmaaInput {
  return {
    filingStatus: "MFJ",
    anyPersonAge65: true,
    irmaaBrackets: shippedTaxTables().irmaaBrackets,
    projectedMagi: 250000,
    magiTaxYear: 2026,
    rothConversionAmount: 0,
    ...overrides,
  };
}

describe("checkIrmaa", () => {
  it("returns zero when no filing status", () => {
    const result = checkIrmaa(makeIrmaaInput({ filingStatus: null }));
    expect(result.irmaaCost).toBe(0);
  });

  it("returns zero when no one is 65+", () => {
    const result = checkIrmaa(makeIrmaaInput({ anyPersonAge65: false }));
    expect(result.irmaaCost).toBe(0);
  });

  it("returns surcharge when MAGI exceeds IRMAA threshold", () => {
    // MFJ tier 1: above 218000 → surcharge 1148.40 (CMS 2026, B + D × 12)
    // MAGI 250000 > 218000, ≤ 274000 → tier 1
    const result = checkIrmaa(makeIrmaaInput({ projectedMagi: 250000 }));
    expect(result.irmaaCost).toBeCloseTo(1148.4, 2);
  });

  it("returns zero when MAGI is below all thresholds", () => {
    const result = checkIrmaa(makeIrmaaInput({ projectedMagi: 100000 }));
    expect(result.irmaaCost).toBe(0);
  });

  it("warns when Roth conversion pushes MAGI over a cliff", () => {
    // Without conversion: MAGI = 200000 (below 218000) → no surcharge
    // With conversion: MAGI = 200000 + 20000 = 220000 → tier 1, 1148.40
    const result = checkIrmaa(
      makeIrmaaInput({
        projectedMagi: 220000, // includes conversion
        rothConversionAmount: 20000,
      }),
    );
    expect(result.irmaaCost).toBeCloseTo(1148.4, 2);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toContain("IRMAA");
    expect(result.warnings[0]).toBe(
      "IRMAA: the 2026 Roth conversion of $20000 pushed 2026 MAGI over the $218,000 cliff — $1,148.4/yr surcharge a person",
    );
  });

  it("warns when the conversion moves MAGI up a tier (271000 → 276000, tier 1 → tier 2)", () => {
    const result = checkIrmaa(
      makeIrmaaInput({
        projectedMagi: 276000,
        rothConversionAmount: 5000,
      }),
    );
    expect(result.irmaaCost).toBeCloseTo(2884.8, 2); // tier 2 (>274000)
    // Without conversion: 271000 → tier 1 (1148.40) < 2884.80 → should warn
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it("no warning when conversion doesn't change IRMAA tier", () => {
    // With the conversion: 250000; without: 245000. Both are in the first
    // joint tier (> 218000, ≤ 274000; CMS 2026), 1148.40 either way, so the
    // conversion crossed no cliff.
    const result = checkIrmaa(
      makeIrmaaInput({
        projectedMagi: 250000,
        rothConversionAmount: 5000,
      }),
    );
    expect(result.irmaaCost).toBeCloseTo(1148.4, 2);
    expect(result.warnings).toEqual([]);
  });
});

describe("checkHouseholdIrmaa", () => {
  const { anyPersonAge65: _unused, ...input } = makeIrmaaInput({
    projectedMagi: 276000,
    rothConversionAmount: 5000,
  });
  const base = { ...input, personsAge65PlusWithoutPartD: 0 };

  it("charges a person not on Part D the tier's Part B part: 2884.80 + 2434.80", () => {
    // MFJ tier 2 (CMS 2026): Part B 202.90 a month, Part D 37.50.
    const result = checkHouseholdIrmaa({
      ...base,
      personsAge65Plus: 2,
      personsAge65PlusWithoutPartD: 1,
    });
    expect(result.irmaaCost).toBeCloseTo(2884.8 + 2434.8, 2);
  });

  it("refuses more people off Part D than people 65 or older", () => {
    expect(() =>
      checkHouseholdIrmaa({
        ...base,
        personsAge65Plus: 1,
        personsAge65PlusWithoutPartD: 2,
      }),
    ).toThrow("only 1 people 65+");
  });

  it("charges each person 65 or older the per-person surcharge", () => {
    // MFJ tier 2 (> 274000; CMS 2026): 2884.80 a person, two people.
    const result = checkHouseholdIrmaa({ ...base, personsAge65Plus: 2 });
    expect(result.irmaaCost).toBeCloseTo(2 * 2884.8, 2);
  });

  it("one person 65 or older pays once", () => {
    const result = checkHouseholdIrmaa({ ...base, personsAge65Plus: 1 });
    expect(result.irmaaCost).toBeCloseTo(2884.8, 2);
  });

  it("no one 65 or older pays nothing and gets no warning", () => {
    const result = checkHouseholdIrmaa({ ...base, personsAge65Plus: 0 });
    expect(result.irmaaCost).toBe(0);
    expect(result.warnings).toEqual([]);
  });

  it("passes checkIrmaa's warnings through once, not per person", () => {
    const result = checkHouseholdIrmaa({ ...base, personsAge65Plus: 2 });
    expect(result.warnings).toEqual(
      checkIrmaa({ ...base, anyPersonAge65: true }).warnings,
    );
    expect(result.warnings).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// checkAca
// ---------------------------------------------------------------------------

/** checkAca's input with the year's income streams flat, for overrides. */
type AcaFixture = Omit<AcaInput, "income"> & {
  totalTraditionalWithdrawal: number;
  rothConversionAmount: number;
  brokerageGainsPortion: number;
  rothTaxableGrowth: number;
  ssIncome: number;
};

function makeAcaInput(overrides: Partial<AcaFixture> = {}): AcaInput {
  const {
    totalTraditionalWithdrawal,
    rothConversionAmount,
    brokerageGainsPortion,
    rothTaxableGrowth,
    ssIncome,
    ...rest
  }: AcaFixture = {
    enableAcaAwareness: true,
    anyPersonUnder65: true,
    householdSize: 2,
    totalTraditionalWithdrawal: 30000,
    rothConversionAmount: 0,
    brokerageGainsPortion: 5000,
    rothTaxableGrowth: 0,
    ssIncome: 0,
    // factor 1 == no growth applied (matches
    // taxGrowthFactor's own "year === dataYear" identity convention) --
    // these existing fixture-driven tests were written before FPL growth
    // existed and assert against the raw $84,600 (2-person) cliff, so
    // keep them at the no-op factor rather than updating every literal.
    fplGrowthFactor: 1,
    fplByHousehold: shippedTaxTables().fplByHousehold,
    ...overrides,
  };
  return {
    ...rest,
    income: {
      traditionalDraws: totalTraditionalWithdrawal,
      rothTaxableGrowth,
      rothConversions: rothConversionAmount,
      wages: 0,
      realizedGains: brokerageGainsPortion,
      socialSecurity: { gross: ssIncome },
    },
  };
}

describe("checkAca", () => {
  // Verdict N8: a check that didn't run says so, never "lost"; the report
  // reads the status (answer-key ret/A31,
  // `tests/pure/advice/report/aca-irmaa-narrative.test.ts`).
  it("is not checked, with no headroom, when awareness is off", () => {
    const result = checkAca(makeAcaInput({ enableAcaAwareness: false }));
    expect(result.acaStatus).toBe("not_checked");
    expect(result.acaMagiHeadroom).toBe(0);
    expect(result.warnings).toHaveLength(0);
  });

  // Medicare ends the credit only for the person on it (IRC 36B(c)(2)(B);
  // Reg. 1.36B-2(c)(2)): a spouse under 65 is still checked (answer-key
  // ret/A32, `tests/pure/engine/answer-key-aca.test.ts`), so only a
  // household where everyone is 65+ goes unchecked.
  it("is not checked, with no headroom, when everyone is 65 or older", () => {
    const result = checkAca(makeAcaInput({ anyPersonUnder65: false }));
    expect(result.acaStatus).toBe("not_checked");
    expect(result.acaMagiHeadroom).toBe(0);
  });

  it("preserves subsidy when MAGI is below cliff", () => {
    // Household size 2: FPL = 21150, cliff = 84600
    // MAGI = 30000 + 0 + 5000 + 0 = 35000 < 84600
    const result = checkAca(makeAcaInput());
    expect(result.acaStatus).toBe("kept");
    expect(result.acaMagiHeadroom).toBeCloseTo(84600 - 35000, 0);
    expect(result.warnings).toHaveLength(0);
  });

  it("warns when MAGI exceeds cliff", () => {
    // Push MAGI over 84600 (household size 2)
    const result = checkAca(
      makeAcaInput({ totalTraditionalWithdrawal: 80000 }),
    );
    // MAGI = 80000 + 0 + 5000 + 0 = 85000 > 84600
    expect(result.acaStatus).toBe("lost");
    expect(result.acaMagiHeadroom).toBe(0);
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.warnings[0]).toContain("ACA");
    expect(result.warnings[0]).toContain("cliff");
  });

  it("reads the ACA MAGI to the cent, whatever the term order (exactly at the cliff)", () => {
    // MAGI is 84,600.00 to the cent (84600 or 84599.99999999999 by term
    // order), the 2-person cliff: kept with no headroom (IRC 36B(c)(1)(A):
    // "not more than" 400% keeps the credit).
    const result = checkAca(
      makeAcaInput({
        totalTraditionalWithdrawal: 15821.05,
        rothConversionAmount: 46201.95,
        brokerageGainsPortion: 7842.51,
        rothTaxableGrowth: 3097.57,
        ssIncome: 11636.92,
      }),
    );
    expect(result.acaStatus).toBe("kept");
    expect(result.acaMagiHeadroom).toBe(0);
  });

  it("one cent over the cliff loses the credit", () => {
    // 84,600.01 > 84,600 (IRC 36B(c)(1)(A)).
    const result = checkAca(
      makeAcaInput({
        totalTraditionalWithdrawal: 79600.01,
        brokerageGainsPortion: 5000,
      }),
    );
    expect(result.acaStatus).toBe("lost");
    expect(result.acaMagiHeadroom).toBe(0);
  });

  it("warning attributes the overage to brokerage when brokerage gains could cover it", () => {
    // MAGI = 80000 + 0 + 5000 + 0 = 85000, overage = 400, brokerageGainsPortion 5000 >= 400
    const result = checkAca(
      makeAcaInput({ totalTraditionalWithdrawal: 80000 }),
    );
    expect(result.warnings[0]).toContain("sourcing");
    expect(result.warnings[0]).toContain("less from brokerage");
  });

  it("warning omits the brokerage attribution when brokerage gains can't cover the overage", () => {
    // MAGI = 84700 + 0 + 0 + 0 = 84700, overage = 100, brokerageGainsPortion 0 < 100
    const result = checkAca(
      makeAcaInput({
        totalTraditionalWithdrawal: 84700,
        brokerageGainsPortion: 0,
      }),
    );
    expect(result.acaStatus).toBe("lost");
    expect(result.warnings[0]).not.toContain("sourcing");
  });

  it("includes Roth conversion in MAGI calculation", () => {
    // Base MAGI = 30000 + 5000 = 35000 (under cliff)
    // With 60000 conversion: 35000 + 60000 = 95000 (over 84600 cliff)
    const result = checkAca(makeAcaInput({ rothConversionAmount: 60000 }));
    expect(result.acaStatus).toBe("lost");
  });

  it("includes full gross SS benefit (not just the taxable slice) in MAGI calculation", () => {
    // Base MAGI = 30000 + 5000 = 35000 (under cliff)
    // ACA MAGI must add back the FULL SS benefit (§36B(d)(2)(B)), not the
    // 0-85% taxable slice used for IRMAA/income tax: 35000 + 50000 = 85000
    // (over 84600 cliff)
    const result = checkAca(makeAcaInput({ ssIncome: 50000 }));
    expect(result.acaStatus).toBe("lost");
  });

  it("includes non-qualified Roth growth income in MAGI (previously omitted here while currentYearMagi/NIIT already included it)", () => {
    // Base MAGI = 30000 + 5000 = 35000 (under cliff). Adding rothTaxableGrowth
    // must push it over the same way rothConversionAmount/ssIncome already do:
    // 35000 + 50000 = 85000 (over 84600 cliff).
    const result = checkAca(makeAcaInput({ rothTaxableGrowth: 50000 }));
    expect(result.acaStatus).toBe("lost");
  });

  it("adjusts cliff by household size (400% of the HHS 2025 guideline)", () => {
    // HHS 2025 poverty guidelines (90 FR 5917), 48 states and DC, used for
    // 2026 coverage. MAGI = 30000 + 5000 = 35000.
    // Household size 1: FPL = 15650, cliff = 62600, headroom 27600
    // Household size 4: FPL = 32150, cliff = 128600, headroom 93600
    // Household size 9 (answer key ret/A22): FPL = 54150 + 5500 = 59650,
    // cliff = 238600, headroom 203600
    const headroom = (householdSize: number) =>
      checkAca(makeAcaInput({ householdSize })).acaMagiHeadroom;
    expect(headroom(1)).toBe(27600);
    expect(headroom(4)).toBe(93600);
    expect(headroom(9)).toBe(203600);
  });
});

// ---------------------------------------------------------------------------
// performRothConversion — Retirement-only scope
// ---------------------------------------------------------------------------

describe("performRothConversion (nonRetirement scope)", () => {
  const indKey = makeIndKey();

  // Each Roth-capable account's Roth part is declared, as the engine's
  // opening state does.
  function accts(): IndividualAccountInput[] {
    return declareOpeningParts(
      [
        makeIndividualAccount({
          name: "Retirement 401k",
          category: "401k",
          taxType: "preTax",
          startingBalance: 100000,
          parentCategory: "Retirement",
        }),
        makeIndividualAccount({
          name: "Portfolio 401k",
          category: "401k",
          taxType: "preTax",
          startingBalance: 400000,
          parentCategory: "Portfolio",
        }),
        makeIndividualAccount({
          name: "Retirement Brokerage",
          category: "brokerage",
          taxType: "afterTax",
          startingBalance: 300000,
          parentCategory: "Retirement",
        }),
      ],
      NO_FLOWS,
    );
  }

  function indBalFor(ia: IndividualAccountInput[]) {
    const m = new Map<string, number>();
    for (const a of ia) m.set(indKey(a), a.startingBalance);
    return m;
  }

  /** Every part's tracked Roth basis, none yet (a conversion adds it). */
  function rothBasisFor(ia: IndividualAccountInput[]) {
    return new Map(ia.map((a) => [indKey(a), initRothBasisState(null, 2026)]));
  }

  function nonRetirementFor(trad401k: number) {
    return {
      total: { "401k": 0, "403b": 0, ira: 0, hsa: 0, brokerage: 0 },
      trad: { "401k": trad401k, "403b": 0, ira: 0, hsa: 0, brokerage: 0 },
      roth: { "401k": 0, "403b": 0, ira: 0, hsa: 0, brokerage: 0 },
      grandTotal: trad401k,
    };
  }

  it("caps the conversion SOURCE amount to Retirement-only pretax, not the blended balances.preTax", () => {
    // Blended preTax = 500000 (Retirement 100k + Portfolio 400k). Bracket
    // room is large (see makeRothInput's own comment: ~151550) -- without
    // the retirement-only cap, conversion would size against the full
    // blended balance.
    const ia = accts();
    const { balances, accountBalance } = openingTotals(ia);
    const result = performRothConversion(
      makeRothInput({
        balances,
        accountBalance,
        parts: {
          accounts: ia,
          balances: indBalFor(ia),
          keyOf: indKey,
          basis: new Map(),
          rothBasis: rothBasisFor(ia),
          year: 2026,
        },
        nonRetirement: nonRetirementFor(400000), // Portfolio 401k's balance
      }),
    );
    // Retirement-only pretax = 500000 - 400000 = 100000, well under the
    // ~151550 bracket-room ceiling -- so the conversion is capped there.
    expect(result.rothConversionAmount).toBeCloseTo(100000, 0);
  });

  it("debits only the Retirement-parented account's indBal, leaving the Portfolio-parented account untouched", () => {
    const ia = accts();
    const { balances, accountBalance } = openingTotals(ia);
    const indBalance = indBalFor(ia);
    performRothConversion(
      makeRothInput({
        balances,
        accountBalance,
        parts: {
          accounts: ia,
          balances: indBalance,
          keyOf: indKey,
          basis: new Map(),
          rothBasis: rothBasisFor(ia),
          year: 2026,
        },
        nonRetirement: nonRetirementFor(400000),
      }),
    );
    const [retirement401k, portfolio401k] = ia;
    expect(indBalance.get(indKey(portfolio401k!))).toBe(400000); // untouched
    expect(indBalance.get(indKey(retirement401k!))).toBeLessThan(100000); // debited
  });

  it("caps the tax-payment gate to Retirement-only brokerage capacity", () => {
    // Retirement-only brokerage = 300000 (the only brokerage account, and
    // it's Retirement-parented) -- same as the blended total here, so this
    // asserts the gate doesn't spuriously fail when nonRetirement has
    // nothing to exclude from THIS category.
    const ia = accts().filter(
      (a) => a.category !== "401k" || a.parentCategory === "Retirement",
    );
    const { balances, accountBalance } = openingTotals(ia);
    const result = performRothConversion(
      makeRothInput({
        balances,
        accountBalance,
        parts: {
          accounts: ia,
          balances: indBalFor(ia),
          keyOf: indKey,
          basis: new Map(),
          rothBasis: rothBasisFor(ia),
          year: 2026,
        },
        nonRetirement: nonRetirementFor(0),
      }),
    );
    expect(result.rothConversionAmount).toBeGreaterThan(0);
  });

  it("shrinks the conversion to what the Retirement-only brokerage can pay, even though blended brokerage could pay it all", () => {
    const ia = declareOpeningParts(
      [
        makeIndividualAccount({
          name: "Retirement 401k",
          category: "401k",
          taxType: "preTax",
          startingBalance: 100000,
          parentCategory: "Retirement",
        }),
        makeIndividualAccount({
          name: "Retirement Brokerage",
          category: "brokerage",
          taxType: "afterTax",
          startingBalance: 500, // negligible -- can't cover any real tax cost
          parentCategory: "Retirement",
        }),
        makeIndividualAccount({
          name: "Portfolio Brokerage",
          category: "brokerage",
          taxType: "afterTax",
          startingBalance: 299500, // makes blended afterTax look fully funded
          parentCategory: "Portfolio",
        }),
      ],
      NO_FLOWS,
    );
    const nonRetirement = {
      total: { "401k": 0, "403b": 0, ira: 0, hsa: 0, brokerage: 299500 },
      trad: { "401k": 0, "403b": 0, ira: 0, hsa: 0, brokerage: 0 },
      roth: { "401k": 0, "403b": 0, ira: 0, hsa: 0, brokerage: 0 },
      grandTotal: 299500,
    };
    const { balances, accountBalance } = openingTotals(ia);
    const result = performRothConversion(
      makeRothInput({
        balances,
        accountBalance,
        parts: {
          accounts: ia,
          balances: indBalFor(ia),
          keyOf: indKey,
          basis: new Map(),
          rothBasis: rothBasisFor(ia),
          year: 2026,
        },
        nonRetirement,
      }),
    );
    // Income 50,000 in the 12% band: the $500 Retirement brokerage pays
    // the largest cent whose exact tax is ≤ $500.00: 4,166.66 (499.9992,
    // charged $500.00; 4,166.67 costs 500.0004); the Portfolio brokerage
    // pays none of it.
    expect(result.rothConversionAmount).toBe(4_166.66);
    expect(result.rothConversionTaxCost).toBe(500);
  });

  it("caps the amount by nonRetirement's Traditional exclusion alone", () => {
    // The parts (conversionParts) hold the 500,000 in one 401(k); the
    // exclusion's 400,000 leaves 100,000 to convert.
    const balances = makeTaxBuckets({ preTax: 500000, afterTax: 300000 });
    const accountBalance = makeAccountBalances({
      preTax: 500000,
      afterTax: 300000,
    });
    const result = performRothConversion(
      makeRothInput({
        balances,
        accountBalance,
        nonRetirement: nonRetirementFor(400000),
      }),
    );
    expect(result.rothConversionAmount).toBeCloseTo(100000, 0);
  });
});

// ---------------------------------------------------------------------------
// performRothConversion — RMD-smoothing elevated ceiling
// ---------------------------------------------------------------------------

describe("performRothConversion (RMD-smoothing elevated ceiling)", () => {
  it("converts even when enableRothConversions is off, if smoothing is active (self-contained toggle)", () => {
    const result = performRothConversion(
      makeRothInput({
        enableRothConversions: false,
        rothBracketTarget: undefined,
        rothConversionTarget: undefined,
        rmdSmoothingTarget: 50000,
        rmdSmoothingMaxBracketTarget: 0.24,
      }),
    );
    expect(result.rothConversionAmount).toBeGreaterThan(0);
  });

  it("respects an explicit rothConversionTarget: 0 opt-out even when smoothing is active", () => {
    const result = performRothConversion(
      makeRothInput({
        enableRothConversions: true,
        rothConversionTarget: 0,
        rmdSmoothingTarget: 50000,
        rmdSmoothingMaxBracketTarget: 0.24,
      }),
    );
    expect(result.rothConversionAmount).toBe(0);
    expect(result.rmdSmoothingShortfall).toBe(50000);
  });

  it("byte-identical to omitting smoothing entirely when rmdSmoothingTarget is 0/undefined", () => {
    const withUndefined = performRothConversion(
      makeRothInput({
        balances: makeTaxBuckets(),
        accountBalance: makeAccountBalances(),
      }),
    );
    const withZero = performRothConversion(
      makeRothInput({
        balances: makeTaxBuckets(),
        accountBalance: makeAccountBalances(),
        rmdSmoothingTarget: 0,
      }),
    );
    expect(withUndefined.rothConversionAmount).toBe(
      withZero.rothConversionAmount,
    );
    expect(withUndefined.rmdSmoothingShortfall).toBeUndefined();
    expect(withZero.rmdSmoothingShortfall).toBeUndefined();
  });

  it("never lowers a household's already-higher existing target below rmdSmoothingMaxBracketTarget", () => {
    // Household already configured at 32% -- smoothing's own max is a
    // lower 12%. The effective ceiling must stay at 32% (the household's
    // own, higher, already-configured value), not drop to 12%.
    const balances = makeTaxBuckets({
      preTax: 10_000_000,
      afterTax: 5_000_000,
    });
    const acctBal = makeAccountBalances({
      preTax: 10_000_000,
      afterTax: 5_000_000,
    });
    const withoutSmoothing = performRothConversion(
      makeRothInput({
        balances: { ...balances },
        accountBalance: { ...acctBal },
        rothBracketTarget: 0.32,
        rothConversionTarget: undefined,
      }),
    );
    const withSmoothing = performRothConversion(
      makeRothInput({
        balances: { ...balances },
        accountBalance: { ...acctBal },
        rothBracketTarget: 0.32,
        rothConversionTarget: undefined,
        rmdSmoothingTarget: 1000, // small -- shouldn't need MORE than 32% already provides
        rmdSmoothingMaxBracketTarget: 0.12, // lower than the household's own 0.32
      }),
    );
    // The household's own 32% ceiling must still apply -- not reduced to 12%.
    expect(withSmoothing.rothConversionAmount).toBeCloseTo(
      withoutSmoothing.rothConversionAmount,
      0,
    );
  });

  it("elevates the effective ceiling up to rmdSmoothingMaxBracketTarget when the household's own target isn't enough room", () => {
    // No existing target at all -- smoothing must supply one, up to its
    // own max, to have any effect (matches the mid-implementation finding
    // that a household with nothing configured gets nothing from a plain
    // floor).
    const result = performRothConversion(
      makeRothInput({
        rothBracketTarget: undefined,
        rothConversionTarget: undefined,
        enableRothConversions: false,
        totalTraditionalWithdrawal: 10000,
        socialSecurity: { gross: 0, taxable: 0 },
        rmdSmoothingTarget: 20000,
        rmdSmoothingMaxBracketTarget: 0.12,
      }),
    );
    // 10% bracket cap is 16550; 20000 needed pushes into the 12% bracket
    // (cap 33725, room 23725). Owner Q-smoothing (2), 2026-11-24:
    // smoothing converts its own target, stopping at income + target when
    // it raised the bracket, not the raised bracket's top: 20000 exactly.
    expect(result.rothConversionAmount).toBe(20000);
    expect(result.rmdSmoothingShortfall).toBe(0);
  });

  it("stops at income + target when a cent over the household's own bracket raises it (Q-smoothing (2))", () => {
    // Income 50,000, own target 12% (top 96,175: room 46,175). A target
    // of 46,175.01 raises the bracket to 22% (top 201,550), and before
    // Q-smoothing filled to that top (151,550); now it converts the
    // target, 46,175.01. A target of exactly 46,175 fits the household's
    // own bracket and converts its own room, as before.
    const at = (rmdSmoothingTarget: number) =>
      performRothConversion(
        makeRothInput({
          balances: makeTaxBuckets(),
          accountBalance: makeAccountBalances(),
          rothBracketTarget: 0.12,
          rmdSmoothingTarget,
          rmdSmoothingMaxBracketTarget: 0.24,
        }),
      ).rothConversionAmount;
    expect(at(46_175.01)).toBe(46_175.01);
    expect(at(46_175)).toBe(46_175);
  });

  it("converts only the smoothing target when conversions are off, even under the household's own bracket (Q-smoothing (2))", () => {
    // Conversions off, a 22% bracket target set for routing (top 201,550,
    // room 151,550): before Q-smoothing a $1,000 smoothing target filled
    // the whole room; now it converts $1,000. With conversions on, the
    // household's own room (151,550) stays the floor.
    const at = (enableRothConversions: boolean) =>
      performRothConversion(
        makeRothInput({
          balances: makeTaxBuckets(),
          accountBalance: makeAccountBalances(),
          enableRothConversions,
          rothBracketTarget: 0.22,
          rmdSmoothingTarget: 1_000,
          rmdSmoothingMaxBracketTarget: 0.24,
        }),
      ).rothConversionAmount;
    expect(at(false)).toBe(1_000);
    expect(at(true)).toBe(151_550);
  });

  it("reports a real, non-zero rmdSmoothingShortfall when even the elevated ceiling isn't enough", () => {
    const result = performRothConversion(
      makeRothInput({
        rothBracketTarget: undefined,
        rothConversionTarget: undefined,
        enableRothConversions: false,
        totalTraditionalWithdrawal: 10000,
        socialSecurity: { gross: 0, taxable: 0 },
        rmdSmoothingTarget: 1_000_000, // far more than even the 12% bracket allows
        rmdSmoothingMaxBracketTarget: 0.12,
      }),
    );
    expect(result.rmdSmoothingShortfall).toBeGreaterThan(0);
    // 12% bracket cap is 33725; conversionRoom = 33725-10000 = 23725 max.
    expect(result.rothConversionAmount).toBeLessThan(1_000_000);
  });

  it("reports the whole target as the shortfall when every Traditional dollar is Portfolio-parented (known gap)", () => {
    // Smoothing's target counts Portfolio-parented Traditional money (the
    // RMD does), but a conversion draws Retirement money only: with all
    // 500,000 Portfolio-parented, nothing converts and the whole 50,000
    // target is reported as the shortfall. Pinned as today's behavior.
    const result = performRothConversion(
      makeRothInput({
        balances: makeTaxBuckets(),
        accountBalance: makeAccountBalances(),
        enableRothConversions: false,
        rothBracketTarget: undefined,
        rmdSmoothingTarget: 50_000,
        rmdSmoothingMaxBracketTarget: 0.24,
        nonRetirement: {
          total: { "401k": 500000, "403b": 0, ira: 0, hsa: 0, brokerage: 0 },
          trad: { "401k": 500000, "403b": 0, ira: 0, hsa: 0, brokerage: 0 },
          roth: { "401k": 0, "403b": 0, ira: 0, hsa: 0, brokerage: 0 },
          grandTotal: 500000,
        },
      }),
    );
    expect(result.rothConversionAmount).toBe(0);
    expect(result.rmdSmoothingShortfall).toBe(50_000);
  });

  it("still respects the Retirement-only capacity cap even when smoothing elevates the target rate", () => {
    const balances = makeTaxBuckets({ preTax: 500000, afterTax: 300000 });
    const accountBalance = makeAccountBalances({
      preTax: 500000,
      afterTax: 300000,
    });
    const result = performRothConversion(
      makeRothInput({
        balances,
        accountBalance,
        rothBracketTarget: undefined,
        rothConversionTarget: undefined,
        enableRothConversions: false,
        totalTraditionalWithdrawal: 0,
        socialSecurity: { gross: 0, taxable: 0 },
        rmdSmoothingTarget: 400000,
        rmdSmoothingMaxBracketTarget: 0.37, // top bracket -- plenty of room by rate
        nonRetirement: {
          total: { "401k": 0, "403b": 0, ira: 0, hsa: 0, brokerage: 0 },
          trad: { "401k": 400000, "403b": 0, ira: 0, hsa: 0, brokerage: 0 }, // only 100000 Retirement-only
          roth: { "401k": 0, "403b": 0, ira: 0, hsa: 0, brokerage: 0 },
          grandTotal: 400000,
        },
      }),
    );
    expect(result.rothConversionAmount).toBeCloseTo(100000, 0);
    expect(result.rmdSmoothingShortfall).toBeGreaterThan(0);
  });
});
