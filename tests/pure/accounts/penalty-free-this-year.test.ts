/** `penaltyFreeThisYear`: an owned account's penalty-free dollars with 59½
 *  judged by month, and `penalizedDraw` charging the year 59½ falls in by
 *  its share of months before 59½. */
import { describe, it, expect } from "vitest";
import { penaltyFreeThisYear } from "@/lib/pure/accounts/penalty-free-this-year";
import { penalizedDraw } from "@/lib/pure/accounts/early-withdrawal-penalty";
import { basisByClockOf } from "@/lib/pure/accounts/early-access";
import type { AccountEligibility } from "@/lib/pure/accounts/eligibility";

const MAY_1967 = { year: 1967, month: 5 }; // 59½ in November 2026

const account = (
  overrides: Partial<Parameters<typeof penaltyFreeThisYear>[1]> = {},
) => ({
  balance: 100000,
  birth: MAY_1967,
  currentYear: 2026,
  isRoth: false,
  ruleOf55Met: false,
  contributionBasis: 0,
  conversionLayers: [],
  ...overrides,
});

describe("penaltyFreeThisYear", () => {
  it("the year 59½ falls in is drawable, with the dollars free before it", () => {
    expect(penaltyFreeThisYear("ira_59_half", account())).toEqual({
      currentAge: 59,
      age59HalfMet: true,
      penaltyFreeAmount: 100000,
      beforeAge59Half: { share: 11 / 12, penaltyFreeAmount: 0 },
    });
  });

  it("the year before is locked and the year after is free all year", () => {
    expect(
      penaltyFreeThisYear("ira_59_half", account({ currentYear: 2025 })),
    ).toEqual({ currentAge: 58, age59HalfMet: false, penaltyFreeAmount: 0 });
    expect(
      penaltyFreeThisYear("ira_59_half", account({ currentYear: 2027 })),
    ).toEqual({
      currentAge: 60,
      age59HalfMet: true,
      penaltyFreeAmount: 100000,
    });
  });

  it("a year whose every month is before 59½ stays locked (born June: 59½ in December)", () => {
    expect(
      penaltyFreeThisYear(
        "ira_59_half",
        account({ birth: { year: 1967, month: 6 } }),
      ).age59HalfMet,
    ).toBe(false);
  });

  it("Rule of 55 frees the plan before 59½, so nothing is charged by month", () => {
    expect(
      penaltyFreeThisYear("employer_plan", account({ ruleOf55Met: true })),
    ).toEqual({
      currentAge: 59,
      age59HalfMet: true,
      penaltyFreeAmount: 100000,
    });
  });

  it("a Roth IRA's contribution basis stays free before 59½", () => {
    expect(
      penaltyFreeThisYear(
        "ira_59_half",
        account({ isRoth: true, contributionBasis: 30000 }),
      ).beforeAge59Half,
    ).toEqual({ share: 11 / 12, penaltyFreeAmount: 30000 });
  });

  it("an HSA keeps its own age-65 year rule", () => {
    expect(
      penaltyFreeThisYear("hsa_non_medical", account()).beforeAge59Half,
    ).toBeUndefined();
  });
});

describe("penalizedDraw in the year 59½ falls", () => {
  const eligibility = (
    overrides: Partial<AccountEligibility>,
  ): AccountEligibility => ({
    indKey: "k",
    category: "ira",
    taxType: "preTax",
    penaltyFreeAmount: 100000,
    penaltyExposedAmount: 0,
    locked: false,
    allowPenalizedWithdrawals: false,
    ...overrides,
  });

  it("charges the draw by its share of months before 59½", () => {
    expect(
      penalizedDraw(
        eligibility({
          beforeAge59Half: { share: 11 / 12, penaltyFreeAmount: 0 },
        }),
        12000,
      ),
    ).toEqual({ amount: 11000, conversions: [] });
  });

  it("charges a Roth IRA's in-clock conversions and growth by the share, conversions named by it", () => {
    const basis = {
      contributionBasis: 5000,
      conversionLayers: [{ year: 2022, amount: 30000 }],
    };
    const roth = eligibility({
      taxType: "taxFree",
      penaltyFreeAmount: 38000,
      beforeAge59Half: { share: 11 / 12, penaltyFreeAmount: 5000 },
      rothBasis: { remaining: 35000, byClock: basisByClockOf(basis, 2026) },
    });
    expect(penalizedDraw(roth, 38000)).toEqual({
      amount: 30250,
      conversions: [{ year: 2022, taken: 27500 }],
    });
  });

  it("charges nothing when the draw takes only what was free before 59½", () => {
    const roth = eligibility({
      taxType: "taxFree",
      penaltyFreeAmount: 38000,
      beforeAge59Half: { share: 11 / 12, penaltyFreeAmount: 5000 },
      rothBasis: {
        remaining: 5000,
        byClock: basisByClockOf(
          { contributionBasis: 5000, conversionLayers: [] },
          2026,
        ),
      },
    });
    expect(penalizedDraw(roth, 5000)).toBeUndefined();
  });
});
