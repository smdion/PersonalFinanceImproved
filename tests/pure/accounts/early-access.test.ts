/**
 * Tests for the Tax Buckets tool's early-access (Rule of 55 / Roth
 * ordering rules) computation.
 */
import { describe, it, expect } from "vitest";
import {
  resolveSeparationYear,
  isRuleOf55Eligible,
  projectedSeparationYear,
} from "@/lib/pure/accounts/separation-year";
import {
  computeBrokerageAccess,
  computeTraditionalIraAccess,
  computeEmployerPlanPreTaxAccess,
  computeEmployerPlanRothAccess,
  computeRothIraAccess,
  conversionLayersOf,
  basisByClockOf,
  penaltyFreePrefixAmount,
  accountAccessSlices,
} from "@/lib/pure/accounts/early-access";
import type { RuleOf55Status } from "@/lib/pure/accounts/account-balances.types";

describe("basisByClockOf", () => {
  it("keeps the conversions oldest first, each marked by its clock", () => {
    expect(
      basisByClockOf(
        {
          contributionBasis: 1000,
          conversionLayers: [
            { year: 2019, amount: 300 },
            { year: 2020, amount: 2000 },
            { year: 2021, amount: -50 },
            { year: 2024, amount: 500 },
          ],
        },
        2026,
      ),
    ).toEqual({
      contributionBasis: 1000,
      layers: [
        { year: 2019, amount: 300, seasoned: true },
        { year: 2020, amount: 2000, seasoned: true },
        { year: 2024, amount: 500, seasoned: false },
      ],
    });
  });
});

describe("resolveSeparationYear", () => {
  it("prefers an explicit separation year over derived data", () => {
    const result = resolveSeparationYear({
      explicitSeparationYear: 2040,
      linkedJobs: [
        { endDate: new Date("2020-01-01T00:00:00"), isSpeculative: false },
      ],
      currentDate: new Date("2026-01-01T00:00:00"),
    });
    expect(result).toEqual({ year: 2040, source: "explicit" });
  });

  it("derives from an ended job's real endDate, not filtered as inactive", () => {
    // A dormant former-employer plan: the job ended years ago. Must NOT be
    // excluded the way filterActiveJobs()/isActive filtering would exclude it.
    const result = resolveSeparationYear({
      explicitSeparationYear: null,
      linkedJobs: [
        { endDate: new Date("2020-06-01T00:00:00"), isSpeculative: false },
      ],
      currentDate: new Date("2026-01-01T00:00:00"),
    });
    expect(result).toEqual({ year: 2020, source: "derived" });
  });

  it("picks the MAX across multiple already-ended linked jobs", () => {
    // Left job A in 2015, left job B (a later employer) in 2020 — both real,
    // already-happened separations. Must pick 2020, the latest, not 2015.
    const result = resolveSeparationYear({
      explicitSeparationYear: null,
      linkedJobs: [
        { endDate: new Date("2015-01-01T00:00:00"), isSpeculative: false },
        { endDate: new Date("2020-01-01T00:00:00"), isSpeculative: false },
      ],
      currentDate: new Date("2026-01-01T00:00:00"),
    });
    expect(result).toEqual({ year: 2020, source: "derived" });
  });

  it("reports 'active' (not 'no_data') when the only linked job has no real endDate yet — still employed, not unknown", () => {
    const result = resolveSeparationYear({
      explicitSeparationYear: null,
      linkedJobs: [{ endDate: null, isSpeculative: false }],
      currentDate: new Date("2026-01-01T00:00:00"),
    });
    expect(result).toEqual({ year: null, source: "active" });
  });

  it("filters out speculative what-if jobs", () => {
    const result = resolveSeparationYear({
      explicitSeparationYear: null,
      linkedJobs: [
        { endDate: new Date("2020-01-01T00:00:00"), isSpeculative: true },
      ],
      currentDate: new Date("2026-01-01T00:00:00"),
    });
    expect(result).toEqual({ year: null, source: "no_data" });
  });

  it("returns no_data, not ineligible, when no linked job and no explicit date", () => {
    const result = resolveSeparationYear({
      explicitSeparationYear: null,
      linkedJobs: [],
      currentDate: new Date("2026-01-01T00:00:00"),
    });
    expect(result).toEqual({ year: null, source: "no_data" });
  });
});

describe("isRuleOf55Eligible", () => {
  it("is eligible when separation age is exactly 55", () => {
    expect(isRuleOf55Eligible(2042, 1987)).toBe(true);
  });

  it("is eligible for a dormant former-employer plan separated at 56, still true decades later", () => {
    // A subtle case: eligibility is permanent once earned, not tied to
    // "current employer."
    expect(isRuleOf55Eligible(2043, 1987)).toBe(true);
  });

  it("is not eligible when separation happens before 55", () => {
    expect(isRuleOf55Eligible(2032, 1987)).toBe(false); // age 45
  });
});

describe("projectedSeparationYear", () => {
  const active: RuleOf55Status = {
    eligible: false,
    separationYear: null,
    source: "active",
    knownFutureSeparationYear: null,
  };

  it("is the owner's retirement year with no known job end", () => {
    expect(projectedSeparationYear(active, 2040)).toBe(2040);
  });

  it("is a linked job's known end when it falls by the retirement year", () => {
    const known = { ...active, knownFutureSeparationYear: 2038 };
    expect(projectedSeparationYear(known, 2040)).toBe(2038);
  });

  it("is the retirement year when the known end falls after it", () => {
    const known = { ...active, knownFutureSeparationYear: 2045 };
    expect(projectedSeparationYear(known, 2040)).toBe(2040);
  });

  it("is the known end, or none, with no retirement year", () => {
    expect(projectedSeparationYear(active, undefined)).toBeNull();
    const known = { ...active, knownFutureSeparationYear: 2045 };
    expect(projectedSeparationYear(known, undefined)).toBe(2045);
  });

  it("is none once separated, or with no Rule of 55 status", () => {
    const separated: RuleOf55Status = {
      eligible: true,
      separationYear: 2020,
      source: "derived",
      knownFutureSeparationYear: null,
    };
    expect(projectedSeparationYear(separated, 2040)).toBeNull();
    expect(projectedSeparationYear(null, 2040)).toBeNull();
  });
});

describe("computeBrokerageAccess", () => {
  it("is always penalty-free; only growth is taxable", () => {
    const slices = computeBrokerageAccess(23697.52, 10120.24);
    expect(slices).toEqual([
      {
        label: "Cost basis",
        amount: 10120.24,
        penaltyFree: true,
        taxFree: true,
      },
      {
        label: "Growth",
        amount: 23697.52 - 10120.24,
        penaltyFree: true,
        taxFree: false,
      },
    ]);
  });
});

describe("computeTraditionalIraAccess", () => {
  it("is penalty-free only at 59½, always taxable", () => {
    expect(computeTraditionalIraAccess(100000, false)).toEqual([
      {
        label: "Traditional IRA",
        amount: 100000,
        penaltyFree: false,
        taxFree: false,
      },
    ]);
    expect(computeTraditionalIraAccess(100000, true)).toEqual([
      {
        label: "Traditional IRA",
        amount: 100000,
        penaltyFree: true,
        taxFree: false,
      },
    ]);
  });
});

describe("Tax Buckets' 59½ line, by attained age (IRC 72(t)(2)(A)(i))", () => {
  // "On or after the date on which the employee attains age 59½": a
  // fractional age at the line. November's RT49 (penalty-free from 59)
  // survived every test, which checked 56 and 60 only. A plan year judges
  // 59½ by month (shareOfYearBeforeAge); Tax Buckets by its year age.
  it.each([
    [59, false],
    [59.49, false],
    [59.5, true],
  ])("age %s: penalty-free %s", (age, free) => {
    const slices = (rule: "ira_59_half" | "employer_plan") =>
      accountAccessSlices(
        rule,
        {
          balance: 1000,
          currentAge: age,
          currentYear: 2026,
          isRoth: false,
          ruleOf55Met: false,
          contributionBasis: 0,
          conversionLayers: [],
        },
        null,
      );
    expect(slices("ira_59_half")[0]!.penaltyFree).toBe(free);
    expect(slices("employer_plan")[0]!.penaltyFree).toBe(free);
  });
});

describe("computeEmployerPlanPreTaxAccess", () => {
  it("is penalty-free once Rule-of-55-eligible, even under 59½ — the case round 2 caught", () => {
    // A 56-year-old, Rule-of-55-eligible for this account: the household's
    // full preTax 401k balance must show penalty-free, not locked.
    const slices = computeEmployerPlanPreTaxAccess(200037.65, false, true);
    expect(slices).toEqual([
      {
        label: "Traditional",
        amount: 200037.65,
        penaltyFree: true,
        taxFree: false,
      },
    ]);
  });

  it("is locked pre-59½ when not Rule-of-55-eligible", () => {
    const slices = computeEmployerPlanPreTaxAccess(200037.65, false, false);
    expect(slices[0]!.penaltyFree).toBe(false);
  });

  it("is penalty-free at 59½ regardless of Rule of 55", () => {
    const slices = computeEmployerPlanPreTaxAccess(200037.65, true, false);
    expect(slices[0]!.penaltyFree).toBe(true);
  });
});

describe("computeEmployerPlanRothAccess", () => {
  it("shares the same penalty-free gate as the preTax slice of the same account (Rule of 55 frees the whole plan)", () => {
    const slices = computeEmployerPlanRothAccess(92992.68, false, true, 40000);
    const basisSlice = slices.find((s) => s.label.startsWith("Basis"))!;
    const growthSlice = slices.find((s) => s.label.startsWith("Growth"))!;
    expect(basisSlice.penaltyFree).toBe(true);
    expect(growthSlice.penaltyFree).toBe(true); // same gate, not independently computed
    expect(basisSlice.taxFree).toBe(true);
    expect(growthSlice.taxFree).toBe(false);
    expect(basisSlice.amount).toBe(40000);
    expect(growthSlice.amount).toBeCloseTo(92992.68 - 40000, 2);
  });

  it("caps entered basis at the account balance", () => {
    const slices = computeEmployerPlanRothAccess(1000, true, true, 5000);
    const basisSlice = slices.find((s) => s.label.startsWith("Basis"))!;
    expect(basisSlice.amount).toBe(1000);
  });
});

describe("computeRothIraAccess", () => {
  it("a recent conversion is penalty-free once the owner is 59½ (the 5-year conversion penalty applies only under 59½)", () => {
    const slices = (age: number) =>
      computeRothIraAccess({
        balance: 100000,
        age59HalfMet: age >= 59.5,
        currentYear: 2050,
        contributionBasis: 20000,
        conversionLayers: [{ year: 2048, amount: 30000 }],
      });
    const conv = (age: number) =>
      slices(age).find((s) => s.label === "Conversion basis")!.penaltyFree;
    expect(conv(55)).toBe(false);
    expect(conv(60)).toBe(true);
  });

  it("contribution basis is always penalty-free and tax-free, no clock", () => {
    const slices = computeRothIraAccess({
      balance: 188268.24,
      age59HalfMet: false,
      currentYear: 2026,
      contributionBasis: 50000,
      conversionLayers: [],
    });
    const contribSlice = slices.find((s) => s.label === "Contribution basis")!;
    expect(contribSlice.amount).toBe(50000);
    expect(contribSlice.penaltyFree).toBe(true);
    expect(contribSlice.taxFree).toBe(true);
    // No conversion basis entered — no conversion slice.
    expect(slices.find((s) => s.label === "Conversion basis")).toBeUndefined();
  });

  // Each conversion has its own clock (IRC 408A(d)(3)(F); Reg. 1.408A-6
  // A-5(c)) and they come out first in, first out (A-8); answer-key
  // ret/E19 (`answer-key-penalties.test.ts`) is the worked case (verdict
  // K-E, which this replaced: one clock from the latest conversion).
  it("each conversion runs its own 5-year clock: a seasoned 2020 conversion is free beside a 2025 one", () => {
    const slices = computeRothIraAccess({
      balance: 100000,
      age59HalfMet: false,
      currentYear: 2026,
      contributionBasis: 0,
      conversionLayers: [
        { year: 2020, amount: 40000 },
        { year: 2025, amount: 60000 },
      ],
    });
    const conversions = slices.filter((s) => s.label === "Conversion basis");
    expect(conversions.map((s) => [s.amount, s.penaltyFree])).toEqual([
      [40000, true],
      [60000, false],
    ]);
    expect(conversions.every((s) => s.taxFree)).toBe(true);
    expect(penaltyFreePrefixAmount(slices)).toBe(40000);
  });

  it("stored basis (one pooled total) still reads its clock from the latest conversion year", () => {
    // What `account_basis` can say: one total and one year, so a stored
    // 2020 + 2025 ladder is one 2025 layer (understated, never overstated).
    const slices = computeRothIraAccess({
      balance: 100000,
      age59HalfMet: false,
      currentYear: 2026,
      contributionBasis: 0,
      conversionLayers: conversionLayersOf({
        year: 2026,
        conversionBasis: 100000,
        latestConversionYear: 2025,
      }),
    });
    const conversionSlice = slices.find((s) => s.label === "Conversion basis")!;
    expect(conversionSlice.penaltyFree).toBe(false);
    expect(conversionSlice.taxFree).toBe(true); // conversions are always tax-free
  });

  it("the balance cap keeps the oldest conversions", () => {
    const slices = computeRothIraAccess({
      balance: 50000,
      age59HalfMet: false,
      currentYear: 2026,
      contributionBasis: 0,
      conversionLayers: [
        { year: 2020, amount: 40000 },
        { year: 2025, amount: 60000 },
      ],
    });
    expect(slices.map((s) => [s.label, s.amount, s.penaltyFree])).toEqual([
      ["Contribution basis", 0, true],
      ["Conversion basis", 40000, true],
      ["Conversion basis", 10000, false],
      ["Growth", 0, false],
    ]);
  });

  it("conversion basis becomes penalty-free once 5 years have passed since the latest conversion", () => {
    const slices = computeRothIraAccess({
      balance: 100000,
      age59HalfMet: false,
      currentYear: 2030,
      contributionBasis: 0,
      conversionLayers: [{ year: 2025, amount: 100000 }],
    });
    const conversionSlice = slices.find((s) => s.label === "Conversion basis")!;
    expect(conversionSlice.penaltyFree).toBe(true);
  });

  it("growth needs age 59½ for both penalty-free and tax-free", () => {
    const under = computeRothIraAccess({
      balance: 100000,
      age59HalfMet: false,
      currentYear: 2026,
      contributionBasis: 20000,
      conversionLayers: [],
    });
    const growthUnder = under.find((s) => s.label === "Growth")!;
    expect(growthUnder.amount).toBe(80000);
    expect(growthUnder.penaltyFree).toBe(false);
    expect(growthUnder.taxFree).toBe(false);

    const over = computeRothIraAccess({
      balance: 100000,
      age59HalfMet: true,
      currentYear: 2026,
      contributionBasis: 20000,
      conversionLayers: [],
    });
    const growthOver = over.find((s) => s.label === "Growth")!;
    expect(growthOver.penaltyFree).toBe(true);
    expect(growthOver.taxFree).toBe(true);
  });

  it("caps contribution + conversion basis at the total balance", () => {
    const slices = computeRothIraAccess({
      balance: 1000,
      age59HalfMet: false,
      currentYear: 2026,
      contributionBasis: 800,
      conversionLayers: [{ year: 2020, amount: 800 }],
    });
    const contrib = slices.find((s) => s.label === "Contribution basis")!;
    const conversion = slices.find((s) => s.label === "Conversion basis")!;
    const growth = slices.find((s) => s.label === "Growth")!;
    expect(contrib.amount).toBe(800);
    expect(conversion.amount).toBe(200); // capped to what's left
    expect(growth.amount).toBe(0);
  });
});
