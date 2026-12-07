/**
 * A year's limits table that lacks a limit an age or year needs: the limit is absent, never a
 * $0 limit or $0 room. Invented figures only.
 */
import { describe, it, expect } from "vitest";
import {
  irsLimitOrNull,
  payrollFicaExemptCap,
  resolvePriorYearLimit,
} from "@/lib/pure/contributions/irs-limits";
import { capContributionsByLimitGroup } from "@/lib/pure/contributions/contribution-caps";
import type { CapRow } from "@/lib/pure/contributions/contribution-caps.types";
import { missingLimitsWarning } from "@/lib/pure/tax/resolve-tax-year";

const full = {
  "401k_employee_limit": 20000,
  "401k_catchup_limit": 7000,
  "401k_super_catchup_limit": 10000,
  "401k_total_additions_limit": 60000,
  ira_limit: 6000,
  ira_catchup_limit: 1000,
  hsa_individual_limit: 4000,
  hsa_family_limit: 8000,
  hsa_catchup_limit: 1000,
};
/** The year's table has no catch-up rows. */
const {
  "401k_catchup_limit": _a,
  "401k_super_catchup_limit": _b,
  ira_catchup_limit: _c,
  hsa_catchup_limit: _d,
  ...noCatchup
} = full;
const TAX_YEAR = 2030;

describe("a missing catch-up is an absent limit, not a $0 catch-up", () => {
  it("irsLimitOrNull: absent when the age's catch-up row is missing", () => {
    expect(irsLimitOrNull("401k", 55, null, noCatchup)).toBeNull();
    expect(irsLimitOrNull("401k", 61, null, noCatchup)).toBeNull();
    expect(irsLimitOrNull("hsa", 56, "family", noCatchup)).toBeNull();
    expect(irsLimitOrNull("ira", 55, null, {})).toBeNull();
  });

  it("irsLimitOrNull: sized when the age needs no missing row", () => {
    expect(irsLimitOrNull("401k", 40, null, noCatchup)).toBe(20000);
    expect(irsLimitOrNull("401k", 61, null, full)).toBe(30000);
    expect(irsLimitOrNull("hsa", 56, "family", full)).toBe(9000);
  });

  it("the payroll FICA-exempt cap is unknown, as with a missing base", () => {
    expect(payrollFicaExemptCap("hsa", 56, "self_only", noCatchup, 0)).toBe(
      Infinity,
    );
  });

  it("the 402(g) cap: not capped, flagged no-limit-data", () => {
    const r: CapRow = {
      id: 1,
      personId: 1,
      accountType: "401k",
      hsaCoverageType: null,
      regularAnnual: 25000,
      bonusAnnual: 0,
      employerAnnual: 0,
      reducesCompensation: false,
    };
    const out = capContributionsByLimitGroup([r], {
      taxYear: TAX_YEAR,
      filingStatus: "Single",
      limits: noCatchup,
      people: [{ id: 1, birthYear: TAX_YEAR - 55, wages: 100000 }],
    }).byRow.get(1)!;
    expect(out.cappedAnnual).toBe(25000);
    expect(out.reason).toBe("no-limit-data");
  });

  it("an unknown age: the largest catch-up is unknown too", () => {
    const r: CapRow = {
      id: 2,
      personId: 1,
      accountType: "401k",
      hsaCoverageType: null,
      regularAnnual: 25000,
      bonusAnnual: 0,
      employerAnnual: 0,
      reducesCompensation: false,
    };
    const { "401k_super_catchup_limit": _s, ...noSuper } = full;
    const out = capContributionsByLimitGroup([r], {
      taxYear: TAX_YEAR,
      filingStatus: "Single",
      limits: noSuper,
      people: [{ id: 1, birthYear: null, wages: 100000 }],
    }).byRow.get(2)!;
    expect(out.cappedAnnual).toBe(25000);
    expect(out.reason).toBe("no-limit-data");
  });
});

describe("a prior year's missing limit is absent, not $0 room", () => {
  it("no base row for the prior year", () => {
    expect(resolvePriorYearLimit("ira", 45, null, {})).toBeNull();
  });

  it("no catch-up row for the prior year's age", () => {
    expect(resolvePriorYearLimit("ira", 56, null, noCatchup)).toBeNull();
    expect(resolvePriorYearLimit("ira", 45, null, noCatchup)).toBe(6000);
  });
});

describe("the projection's note names the limit and year", () => {
  it("says the limit isn't held, not that it counts as $0", () => {
    const [warning] = missingLimitsWarning(
      { "401k_employee_limit": 24500 },
      [
        { taxYear: 2025, limitType: "401k_employee_limit" },
        { taxYear: 2025, limitType: "401k_catchup_limit" },
        { taxYear: 2026, limitType: "401k_employee_limit" },
      ],
      2026,
    );
    expect(warning).toBe(
      "The 2026 tax data has no 401k catch-up (50+) limit, so contributions that need it aren't held to an IRS limit. Add it in Settings → Reference Data.",
    );
  });
});
