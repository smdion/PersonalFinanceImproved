/**
 * Tests for computeWithdrawalEligibility, including the tracked-basis
 * behavior. Not yet wired into the engine —
 * these are pure-function tests against the locked designs.
 */
import { describeEligibility } from "@/lib/config/eligibility-labels";
import { describe, it, expect } from "vitest";
import {
  computeWithdrawalEligibility,
  computeNonRetirementExclusion,
} from "@/lib/pure/accounts/eligibility";
import type { EligibilityAccountInput } from "@/lib/pure/accounts/eligibility";
import { initRothBasisState } from "@/lib/pure/accounts/roth-basis-tracking";
import type { EligibilityReason } from "@/lib/config/eligibility-reason";
import { formatCurrency } from "@/lib/utils/format";

/** The reason's words in nominal dollars; no reason fails the case. */
function words(reason: EligibilityReason | undefined): string {
  if (!reason) throw new Error("no eligibility reason");
  return describeEligibility(reason, formatCurrency);
}

const indKey = (ia: {
  name: string;
  category: string;
  taxType: string;
  ownerPersonId?: number;
}) =>
  `${ia.name}::${ia.category}::${ia.taxType}::${ia.ownerPersonId ?? "joint"}`;

function account(
  overrides: Partial<EligibilityAccountInput>,
): EligibilityAccountInput {
  return {
    name: "Test Account",
    category: "401k",
    taxType: "preTax",
    ownerPersonId: 1,
    ownerBirth: { year: 1990, month: 1 },
    ...overrides,
  };
}

describe("computeWithdrawalEligibility", () => {
  it("locks a 401k when Rule of 55 hasn't been met and the owner is under 59.5", () => {
    const ia = account({
      name: "Old Employer 401k",
      ownerBirth: { year: 1990, month: 1 }, // age 36 in 2026
      ruleOf55: {
        eligible: false,
        separationYear: 2020,
        source: "derived",
        knownFutureSeparationYear: null,
      },
    });
    const record = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[indKey(ia), 100000]]),
      indKey,
      indBasis: new Map(),
    });
    const entry = record.byKey.get(indKey(ia))!;
    expect(entry.penaltyExposedAmount).toBe(100000);
    expect(entry.penaltyFreeAmount).toBe(0);
    expect(record.totalPenaltyExposed).toBe(100000);
    expect(record.penaltyExposedTrad["401k"]).toBe(100000);
    expect(words(entry.reason)).toBe(
      "Locked until Rule of 55 or age 59½ (currently 36)",
    );
  });

  it("does not lock a 401k once Rule of 55 was already met (separated at/after 55)", () => {
    const ia = account({
      name: "Rule of 55 401k",
      ownerBirth: { year: 1971, month: 1 }, // age 55 in 2026
      ruleOf55: {
        eligible: true,
        separationYear: 2026,
        source: "derived",
        knownFutureSeparationYear: null,
      },
    });
    const record = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[indKey(ia), 100000]]),
      indKey,
      indBasis: new Map(),
    });
    const entry = record.byKey.get(indKey(ia))!;
    expect(entry.penaltyExposedAmount).toBe(0);
    expect(entry.penaltyFreeAmount).toBe(100000);
    expect(record.totalPenaltyExposed).toBe(0);
    expect(words(entry.reason)).toBe(
      "Eligible — Rule of 55 met (separated 2026)",
    );
  });

  it("does not lock a 401k once the owner turns 59.5 regardless of Rule of 55", () => {
    const ia = account({
      name: "Still Employed 401k",
      ownerBirth: { year: 1966, month: 1 }, // age 60 in 2026 (>= 59.5 threshold)
      ruleOf55: {
        eligible: false,
        separationYear: null,
        source: "active",
        knownFutureSeparationYear: null,
      },
    });
    const record = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[indKey(ia), 50000]]),
      indKey,
      indBasis: new Map(),
    });
    const entry = record.byKey.get(indKey(ia))!;
    expect(entry.penaltyExposedAmount).toBe(0);
    // Both gates are satisfied here (age 60, and projectRuleOf55 also
    // resolves Rule of 55 as met by assuming separation in the projected
    // year itself, since source is "active" with no known future date) —
    // Rule of 55 is reported first when both apply.
    expect(words(entry.reason)).toBe(
      "Eligible — Rule of 55 met (separated 2026)",
    );
  });

  it("projects a still-employed (source active) worker's Rule of 55 forward to a future year they'd have separated in", () => {
    // Born 1985: turns 55 in 2040. "Now" they're still employed (source
    // "active", no known future separation) — projectRuleOf55 should
    // evaluate as if they separate in the projected year itself.
    const ia = account({
      name: "Future Rule of 55",
      ownerBirth: { year: 1985, month: 1 },
      ruleOf55: {
        eligible: false,
        separationYear: null,
        source: "active",
        knownFutureSeparationYear: null,
      },
    });
    const lockedIn2030 = computeWithdrawalEligibility({
      year: 2030, // age 45 — not yet 55
      indAccounts: [ia],
      indBalance: new Map([[indKey(ia), 80000]]),
      indKey,
      indBasis: new Map(),
    }).byKey.get(indKey(ia))!;
    expect(lockedIn2030.penaltyExposedAmount).toBe(80000);

    const eligibleIn2041 = computeWithdrawalEligibility({
      year: 2041, // age 56 — separating (projected) at 56, Rule of 55 met
      indAccounts: [ia],
      indBalance: new Map([[indKey(ia), 80000]]),
      indKey,
      indBasis: new Map(),
    }).byKey.get(indKey(ia))!;
    expect(eligibleIn2041.penaltyExposedAmount).toBe(0);
  });

  describe("ruleOf55ForceIneligible (v0.7.8 forecasting toggle)", () => {
    it("forces a still-employed (source active) worker's projected Rule of 55 to ineligible", () => {
      // Same fixture as the "projects a still-employed worker forward" case
      // above, but with the override on -- year 2041 would normally resolve
      // eligible (age 56, projected separation at 56). This is the exact
      // case a first implementation attempt got wrong: mutating the "now"
      // status's .eligible before projection did nothing here, because
      // projectRuleOf55 recomputes eligible from scratch for source
      // "active" and discards whatever was passed in.
      const ia = account({
        name: "Future Rule of 55",
        ownerBirth: { year: 1985, month: 1 },
        ruleOf55: {
          eligible: false,
          separationYear: null,
          source: "active",
          knownFutureSeparationYear: null,
        },
        ruleOf55ForceIneligible: true,
      });
      const entry = computeWithdrawalEligibility({
        year: 2041, // age 56 -- would be eligible without the override
        indAccounts: [ia],
        indBalance: new Map([[indKey(ia), 80000]]),
        indKey,
        indBasis: new Map(),
      }).byKey.get(indKey(ia))!;
      expect(entry.penaltyExposedAmount).toBe(80000);
      expect(words(entry.reason)).toContain("Rule of 55 marked unavailable");
    });

    it("does NOT lock a 63-year-old with the override on -- the 59½ path still applies", () => {
      // A subtle bug: a naive short-circuit to
      // locked=true would incorrectly lock this account. Rule-of-55-
      // ineligible is not the same as locked -- the pro_rata branch is
      // "Rule of 55 OR 59½", and the override only ever removes the
      // Rule of 55 leg.
      const ia = account({
        name: "Older Worker 401k",
        ownerBirth: { year: 1963, month: 1 }, // age 63 in 2026 -- well past 59.5
        ruleOf55: {
          eligible: false,
          separationYear: null,
          source: "active",
          knownFutureSeparationYear: null,
        },
        ruleOf55ForceIneligible: true,
      });
      const entry = computeWithdrawalEligibility({
        year: 2026,
        indAccounts: [ia],
        indBalance: new Map([[indKey(ia), 60000]]),
        indKey,
        indBasis: new Map(),
      }).byKey.get(indKey(ia))!;
      expect(entry.penaltyExposedAmount).toBe(0);
      expect(entry.penaltyFreeAmount).toBe(60000);
      expect(words(entry.reason)).toBe("Eligible — age 59½ or older");
    });

    it("omitted (default) leaves Rule of 55 projection unaffected -- byte-identical to no override", () => {
      const withoutOverride = account({
        name: "Future Rule of 55",
        ownerBirth: { year: 1985, month: 1 },
        ruleOf55: {
          eligible: false,
          separationYear: null,
          source: "active",
          knownFutureSeparationYear: null,
        },
      });
      const withOverrideFalseish = account({
        ...withoutOverride,
        ruleOf55ForceIneligible: undefined,
      });
      const a = computeWithdrawalEligibility({
        year: 2041,
        indAccounts: [withoutOverride],
        indBalance: new Map([[indKey(withoutOverride), 80000]]),
        indKey,
        indBasis: new Map(),
      }).byKey.get(indKey(withoutOverride))!;
      const b = computeWithdrawalEligibility({
        year: 2041,
        indAccounts: [withOverrideFalseish],
        indBalance: new Map([[indKey(withOverrideFalseish), 80000]]),
        indKey,
        indBasis: new Map(),
      }).byKey.get(indKey(withOverrideFalseish))!;
      expect(a).toEqual(b);
      expect(a.penaltyExposedAmount).toBe(0);
    });
  });

  it("locks a Traditional IRA under 59.5, unlocks at/after 59.5", () => {
    const under = account({
      name: "Trad IRA",
      category: "ira",
      taxType: "preTax",
      ownerBirth: { year: 2000, month: 1 }, // age 26
    });
    const lockedResult = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [under],
      indBalance: new Map([[indKey(under), 40000]]),
      indKey,
      indBasis: new Map(),
    }).byKey.get(indKey(under))!;
    expect(lockedResult.penaltyExposedAmount).toBe(40000);

    const older = account({
      name: "Trad IRA",
      category: "ira",
      taxType: "preTax",
      ownerBirth: { year: 1960, month: 1 }, // age 66
    });
    const eligibleResult = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [older],
      indBalance: new Map([[indKey(older), 40000]]),
      indKey,
      indBasis: new Map(),
    }).byKey.get(indKey(older))!;
    expect(eligibleResult.penaltyExposedAmount).toBe(0);
  });

  it("a Roth IRA with real contribution basis is not locked even for a young owner (contribution basis is always penalty-free)", () => {
    const ia = account({
      name: "Roth IRA",
      category: "ira",
      taxType: "taxFree",
      ownerBirth: { year: 2000, month: 1 }, // age 26 — not 59.5
    });
    const basis = initRothBasisState(
      {
        year: 2024,
        contributionBasis: 20000,
        conversionBasis: 0,
        latestConversionYear: null,
        conversionLayers: [],
        isSeeded: false,
        updatedAt: new Date("2024-01-01"),
      },
      2026,
    );
    const record = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[indKey(ia), 25000]]),
      indKey,
      indBasis: new Map([[indKey(ia), basis]]),
    });
    const entry = record.byKey.get(indKey(ia))!;
    // Contribution-basis slice ($20k) is always penalty-free; the $5k of
    // growth behind it in the prefix is not — per-dollar partition, not the
    // old binary "any penalty-free slice ⇒ whole account not locked" model.
    expect(entry.penaltyFreeAmount).toBe(20000);
    expect(entry.penaltyExposedAmount).toBe(5000);
    // Balance ($25k) exceeds basis ($20k) — some growth is penalty-exposed,
    // so the reason text says "Partially eligible", never plain "Eligible"
    // (that would read as a free lunch on the $5k of growth).
    expect(words(entry.reason)).toBe(
      "Partially eligible — $20,000.00 basis penalty-free, $5,000.00 growth locked until 59½",
    );
    expect(entry.rothBasis?.remaining).toBe(20000);
  });

  it("a Roth IRA with zero basis (all growth) for a young owner IS locked", () => {
    const ia = account({
      name: "Roth IRA (all growth)",
      category: "ira",
      taxType: "taxFree",
      ownerBirth: { year: 2000, month: 1 }, // age 26
    });
    const record = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[indKey(ia), 10000]]),
      indKey,
      indBasis: new Map([[indKey(ia), initRothBasisState(null, 2026)]]),
    });
    const entry = record.byKey.get(indKey(ia))!;
    expect(entry.penaltyExposedAmount).toBe(10000);
    expect(record.penaltyExposedRoth["ira"]).toBe(10000);
    expect(words(entry.reason)).toBe(
      "Locked until age 59½ — no basis remaining",
    );
    expect(entry.rothBasis?.remaining).toBe(0);
  });

  // Basis above the balance (a loss since the stored row) is penalty-free
  // only up to what the account holds, so the reason names $40,000, not $60,000.
  it("a Roth IRA with $60,000 basis on a $40,000 balance names $40,000 basis", () => {
    const ia = account({
      name: "Roth IRA (loss)",
      category: "ira",
      taxType: "taxFree",
      ownerBirth: { year: 1976, month: 1 }, // age 50
    });
    const basis = initRothBasisState(
      {
        year: 2026,
        contributionBasis: 60000,
        conversionBasis: 0,
        latestConversionYear: null,
        conversionLayers: [],
        isSeeded: false,
        updatedAt: new Date("2026-01-01"),
      },
      2026,
    );
    const entry = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[indKey(ia), 40000]]),
      indKey,
      indBasis: new Map([[indKey(ia), basis]]),
    }).byKey.get(indKey(ia))!;
    expect(entry.penaltyFreeAmount).toBe(40000);
    expect(entry.reason).toEqual({ kind: "basis_remaining", basis: 40000 });
  });

  // Under half a cent holds no dollar to lock: not locked, and no reason to
  // word (one that reads the lock would contradict it).
  it("a Roth IRA holding under half a cent is not locked and has no reason", () => {
    const ia = account({
      name: "Roth IRA (dust)",
      category: "ira",
      taxType: "taxFree",
      ownerBirth: { year: 1976, month: 1 },
    });
    const entry = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[indKey(ia), 0.004]]),
      indKey,
      indBasis: new Map([[indKey(ia), initRothBasisState(null, 2026)]]),
    }).byKey.get(indKey(ia))!;
    expect(entry.penaltyExposedAmount).toBe(0);
    expect(entry.locked).toBe(false);
    expect(entry.reason).toBeUndefined();
  });

  describe("conversions in their five-year clocks", () => {
    /** Age 50 in 2026, $10,000 contributions, one conversion. */
    function rothWithConversion(
      balance: number,
      conversion: { amount: number; year: number | null },
      contributionBasis = 10000,
    ) {
      const ia = account({
        name: "Roth IRA (converted)",
        category: "ira",
        taxType: "taxFree",
        ownerBirth: { year: 1976, month: 1 },
      });
      const basis = initRothBasisState(
        {
          year: 2026,
          contributionBasis,
          conversionBasis: conversion.amount,
          latestConversionYear: conversion.year,
          conversionLayers: [
            { year: conversion.year ?? 2026, amount: conversion.amount },
          ],
          isSeeded: false,
          updatedAt: new Date("2026-01-01"),
        },
        2026,
      );
      return computeWithdrawalEligibility({
        year: 2026,
        indAccounts: [ia],
        indBalance: new Map([[indKey(ia), balance]]),
        indKey,
        indBasis: new Map([[indKey(ia), basis]]),
      }).byKey.get(indKey(ia))!;
    }

    it("a 2024 conversion waits apart from growth and frees in 2029", () => {
      const entry = rothWithConversion(50000, { amount: 20000, year: 2024 });
      expect(entry.penaltyFreeAmount).toBe(10000);
      expect(entry.reason).toEqual({
        kind: "basis_partial",
        basis: 10000,
        growthLocked: 20000,
        conversionWaiting: { amount: 20000, freeFromYear: 2029 },
      });
      expect(words(entry.reason)).toBe(
        "Partially eligible — $10,000.00 basis penalty-free, $20,000.00 growth locked until 59½; $20,000.00 converted in the last five years, the first frees in 2029",
      );
    });

    it("a seasoned 2020 conversion is penalty-free basis", () => {
      const entry = rothWithConversion(50000, { amount: 20000, year: 2020 });
      expect(entry.reason).toEqual({
        kind: "basis_partial",
        basis: 30000,
        growthLocked: 20000,
      });
    });

    it("with no contributions, a waiting conversion is no_basis that names it", () => {
      const entry = rothWithConversion(30000, { amount: 20000, year: 2024 }, 0);
      expect(entry.locked).toBe(true);
      expect(entry.reason).toEqual({
        kind: "no_basis",
        conversionWaiting: { amount: 20000, freeFromYear: 2029 },
      });
      expect(words(entry.reason)).toBe(
        "Locked — no penalty-free basis; $20,000.00 converted in the last five years, the first frees in 2029",
      );
    });

    it("a conversion with no year on record is dated at its 2026 row: frees in 2031", () => {
      const entry = rothWithConversion(30000, { amount: 20000, year: null });
      expect(entry.reason).toEqual({
        kind: "basis_partial",
        basis: 10000,
        growthLocked: 0,
        conversionWaiting: { amount: 20000, freeFromYear: 2031 },
      });
      expect(words(entry.reason)).toBe(
        "Partially eligible — $10,000.00 basis penalty-free, $20,000.00 converted in the last five years, the first frees in 2031",
      );
    });

    it("a waiting conversion past the balance waits only for what the balance holds", () => {
      const entry = rothWithConversion(25000, { amount: 20000, year: 2024 });
      expect(entry.reason).toEqual({
        kind: "basis_partial",
        basis: 10000,
        growthLocked: 0,
        conversionWaiting: { amount: 15000, freeFromYear: 2029 },
      });
    });
  });

  it("locks an HSA through the year of 65, unlocks after it", () => {
    const young = account({
      name: "HSA",
      category: "hsa",
      taxType: "hsa",
      ownerBirth: { year: 1980, month: 1 }, // age 46
    });
    const lockedResult = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [young],
      indBalance: new Map([[indKey(young), 15000]]),
      indKey,
      indBasis: new Map(),
    }).byKey.get(indKey(young))!;
    expect(lockedResult.penaltyExposedAmount).toBe(15000);
    expect(words(lockedResult.reason)).toBe(
      "Locked through the year of age 65 — non-medical withdrawal penalty (currently 46)",
    );

    const old = account({
      name: "HSA",
      category: "hsa",
      taxType: "hsa",
      ownerBirth: { year: 1955, month: 1 }, // age 71
    });
    const eligibleResult = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [old],
      indBalance: new Map([[indKey(old), 15000]]),
      indKey,
      indBasis: new Map(),
    }).byKey.get(indKey(old))!;
    expect(eligibleResult.penaltyExposedAmount).toBe(0);
    expect(words(eligibleResult.reason)).toBe(
      "Eligible — past the year of age 65",
    );
  });

  it("an HSA holding under half a cent before 65 is not locked and has no reason", () => {
    const ia = account({
      name: "HSA",
      category: "hsa",
      taxType: "hsa",
      ownerBirth: { year: 1980, month: 1 },
    });
    const entry = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[indKey(ia), 0.004]]),
      indKey,
      indBasis: new Map(),
    }).byKey.get(indKey(ia))!;
    expect(entry.locked).toBe(false);
    expect(entry.reason).toBeUndefined();
  });

  it("never locks brokerage regardless of age", () => {
    const ia = account({
      name: "Brokerage",
      category: "brokerage",
      taxType: "afterTax",
      ownerBirth: { year: 2005, month: 1 }, // age 21
    });
    const record = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[indKey(ia), 30000]]),
      indKey,
      indBasis: new Map(),
    });
    expect(record.byKey.get(indKey(ia))!.penaltyExposedAmount).toBe(0);
    expect(record.totalPenaltyExposed).toBe(0);
    expect(words(record.byKey.get(indKey(ia))!.reason)).toBe(
      "Always accessible — no age or employer restriction",
    );
  });

  it("never locks a joint account (no ownerPersonId to resolve an age from)", () => {
    const ia = account({
      name: "Joint 401k",
      ownerPersonId: undefined,
      ownerBirth: undefined,
      ruleOf55: null,
    });
    const record = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[indKey(ia), 60000]]),
      indKey,
      indBasis: new Map(),
    });
    expect(record.byKey.get(indKey(ia))!.penaltyExposedAmount).toBe(0);
    expect(words(record.byKey.get(indKey(ia))!.reason)).toBe(
      "No individual eligibility rule (joint account)",
    );
  });

  it("totalPenaltyExposed is 0 when nothing is locked — the byte-identity no-op signal", () => {
    const ia = account({
      name: "Eligible 401k",
      ownerBirth: { year: 1960, month: 1 },
      ruleOf55: {
        eligible: true,
        separationYear: 2020,
        source: "derived",
        knownFutureSeparationYear: null,
      },
    });
    const record = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[indKey(ia), 100000]]),
      indKey,
      indBasis: new Map(),
    });
    expect(record.totalPenaltyExposed).toBe(0);
    for (const cat of Object.keys(record.penaltyExposedTotal)) {
      expect(
        record.penaltyExposedTotal[
          cat as keyof typeof record.penaltyExposedTotal
        ],
      ).toBe(0);
    }
  });

  it("sums locked dollars across multiple accounts and categories", () => {
    const a = account({
      name: "Locked 401k",
      category: "401k",
      taxType: "preTax",
      ownerPersonId: 1,
      ownerBirth: { year: 1995, month: 1 }, // age 31
      ruleOf55: {
        eligible: false,
        separationYear: null,
        source: "no_data",
        knownFutureSeparationYear: null,
      },
    });
    const b = account({
      name: "Locked HSA",
      category: "hsa",
      taxType: "hsa",
      ownerPersonId: 1,
      ownerBirth: { year: 1995, month: 1 },
    });
    const record = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [a, b],
      indBalance: new Map([
        [indKey(a), 70000],
        [indKey(b), 15000],
      ]),
      indKey,
      indBasis: new Map(),
    });
    expect(record.totalPenaltyExposed).toBe(85000);
    expect(record.penaltyExposedTrad["401k"]).toBe(70000);
    expect(record.penaltyExposedTotal["hsa"]).toBe(15000);
  });
});

describe("computeWithdrawalEligibility — tracked basis (indBasis)", () => {
  it("reads the tracked basis, grown since its stale 2020 source", () => {
    const ia = account({
      name: "Roth IRA",
      category: "ira",
      taxType: "taxFree",
      ownerBirth: { year: 2000, month: 1 }, // age 26
    });
    const key = indKey(ia);
    // Tracked state has since grown to real basis via modeled contributions.
    const indBasis = new Map([
      [
        key,
        {
          contributionBasis: 15000,
          conversionLayers: [],
          sourceYear: 2020,
          isSeeded: false,
          stale: true,
        },
      ],
    ]);
    const record = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[key, 20000]]),
      indKey,
      indBasis,
    });
    const entry = record.byKey.get(key)!;
    // Penalty-free via tracked basis ($15k); the $5k of growth behind it
    // is still penalty-exposed.
    expect(entry.penaltyFreeAmount).toBe(15000);
    expect(entry.penaltyExposedAmount).toBe(5000);
    expect(entry.rothBasis?.remaining).toBe(15000);
    expect(words(entry.reason)).toContain("$15,000.00 basis penalty-free");
  });

  it("throws for a Roth part with no tracked basis", () => {
    const ia = account({
      name: "Roth IRA",
      category: "ira",
      taxType: "taxFree",
      ownerBirth: { year: 2000, month: 1 },
    });
    const key = indKey(ia);
    expect(() =>
      computeWithdrawalEligibility({
        year: 2026,
        indAccounts: [ia],
        indBalance: new Map([[key, 20000]]),
        indKey,
        indBasis: new Map(),
      }),
    ).toThrow("has no tracked basis");
  });

  it("reflects basis exhaustion: an account initially eligible via basis becomes locked once tracked basis is drawn to zero", () => {
    const ia = account({
      name: "Roth IRA",
      category: "ira",
      taxType: "taxFree",
      ownerBirth: { year: 2000, month: 1 }, // age 26 — under 59½
    });
    const key = indKey(ia);
    const withBasis = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[key, 5000]]),
      indKey,
      indBasis: new Map([
        [
          key,
          {
            contributionBasis: 5000,
            conversionLayers: [],
            sourceYear: 2020,
            isSeeded: false,
            stale: false,
          },
        ],
      ]),
    }).byKey.get(key)!;
    expect(withBasis.penaltyExposedAmount).toBe(0);

    // Same account, same year, basis now fully drawn down (e.g. by a prior
    // withdrawal this same projected year, per drawFromBasis/applyBasisDraw).
    const basisExhausted = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [ia],
      indBalance: new Map([[key, 5000]]),
      indKey,
      indBasis: new Map([
        [
          key,
          initRothBasisState(null, 2026), // all-zero
        ],
      ]),
    }).byKey.get(key)!;
    expect(basisExhausted.penaltyExposedAmount).toBe(5000);
    expect(words(basisExhausted.reason)).toBe(
      "Locked until age 59½ — no basis remaining",
    );
  });

  // Per-account penalty-allowance override
  describe("allowPenalizedWithdrawals", () => {
    it("defaults to false and leaves the *StillExcluded aggregates identical to the plain ones when no account opts in", () => {
      const ia = account({
        name: "Old Employer 401k",
        ownerBirth: { year: 1990, month: 1 }, // age 36 in 2026
        ruleOf55: {
          eligible: false,
          separationYear: 2020,
          source: "derived",
          knownFutureSeparationYear: null,
        },
      });
      const record = computeWithdrawalEligibility({
        year: 2026,
        indAccounts: [ia],
        indBalance: new Map([[indKey(ia), 100000]]),
        indKey,
        indBasis: new Map(),
      });
      const entry = record.byKey.get(indKey(ia))!;
      expect(entry.allowPenalizedWithdrawals).toBe(false);
      expect(record.penaltyExposedTradStillExcluded).toEqual(
        record.penaltyExposedTrad,
      );
      expect(record.penaltyExposedRothStillExcluded).toEqual(
        record.penaltyExposedRoth,
      );
      expect(record.penaltyExposedTotalStillExcluded).toEqual(
        record.penaltyExposedTotal,
      );
    });

    it("excludes an allowed account's exposed dollars from *StillExcluded while keeping a disallowed sibling's in both", () => {
      const lockedRuleOf55 = {
        eligible: false,
        separationYear: 2020,
        source: "derived" as const,
        knownFutureSeparationYear: null,
      };
      const allowedAcct = account({
        name: "Allowed 401k",
        ownerBirth: { year: 1990, month: 1 },
        ruleOf55: lockedRuleOf55,
        allowPenalizedWithdrawals: true,
      });
      const disallowedAcct = account({
        name: "Disallowed 401k",
        ownerBirth: { year: 1990, month: 1 },
        ruleOf55: lockedRuleOf55,
      });
      const record = computeWithdrawalEligibility({
        year: 2026,
        indAccounts: [allowedAcct, disallowedAcct],
        indBalance: new Map([
          [indKey(allowedAcct), 40000],
          [indKey(disallowedAcct), 60000],
        ]),
        indKey,
        indBasis: new Map(),
      });
      // Both accounts are fully penalty-exposed (Rule of 55 not met, under
      // 59.5) -- the plain aggregate sums both.
      expect(record.penaltyExposedTrad["401k"]).toBe(100000);
      // The "still excluded" aggregate only counts the disallowed account.
      expect(record.penaltyExposedTradStillExcluded["401k"]).toBe(60000);
      expect(
        record.byKey.get(indKey(allowedAcct))?.allowPenalizedWithdrawals,
      ).toBe(true);
      expect(
        record.byKey.get(indKey(disallowedAcct))?.allowPenalizedWithdrawals,
      ).toBe(false);
    });
  });
});

// ---------------------------------------------------------------------------
// computeNonRetirementExclusion + the double-count guard
// ---------------------------------------------------------------------------

describe("computeNonRetirementExclusion", () => {
  it("excludes a Portfolio-parented account's full balance, regardless of age", () => {
    const portfolioBrokerage = account({
      name: "Long Term Brokerage",
      category: "brokerage",
      taxType: "afterTax",
      parentCategory: "Portfolio",
      ownerBirth: { year: 1990, month: 1 }, // young, would be penalty-exposed if it mattered
    });
    const result = computeNonRetirementExclusion(
      [portfolioBrokerage],
      new Map([[indKey(portfolioBrokerage), 1_500_000]]),
      indKey,
    );
    expect(result.total.brokerage).toBe(1_500_000);
    expect(result.grandTotal).toBe(1_500_000);
  });

  it("never counts a Retirement-parented account (explicit or default-undefined)", () => {
    const explicit = account({
      name: "Retirement Brokerage",
      category: "brokerage",
      taxType: "afterTax",
      parentCategory: "Retirement",
    });
    const implicit = account({
      name: "401k",
      category: "401k",
      taxType: "preTax",
      parentCategory: undefined,
    });
    const result = computeNonRetirementExclusion(
      [explicit, implicit],
      new Map([
        [indKey(explicit), 200000],
        [indKey(implicit), 300000],
      ]),
      indKey,
    );
    expect(result.grandTotal).toBe(0);
    expect(result.total.brokerage).toBe(0);
    expect(result.total["401k"]).toBe(0);
  });

  it("splits a roth_traditional category's Portfolio-parented balance into trad/roth", () => {
    const portfolioTrad = account({
      name: "Portfolio 401k Trad",
      category: "401k",
      taxType: "preTax",
      parentCategory: "Portfolio",
    });
    const portfolioRoth = account({
      name: "Portfolio 401k Roth",
      category: "401k",
      taxType: "taxFree",
      parentCategory: "Portfolio",
    });
    const result = computeNonRetirementExclusion(
      [portfolioTrad, portfolioRoth],
      new Map([
        [indKey(portfolioTrad), 100000],
        [indKey(portfolioRoth), 40000],
      ]),
      indKey,
    );
    expect(result.trad["401k"]).toBe(100000);
    expect(result.roth["401k"]).toBe(40000);
    expect(result.total["401k"]).toBe(140000);
    expect(result.grandTotal).toBe(140000);
  });

  it("returns an all-zero result for an empty account list", () => {
    const result = computeNonRetirementExclusion([], new Map(), indKey);
    expect(result.grandTotal).toBe(0);
  });
});

describe("computeWithdrawalEligibility — Portfolio-parented double-count guard (R49)", () => {
  it("still returns a normal, informative byKey entry for a Portfolio-parented account", () => {
    const portfolio401k = account({
      name: "Portfolio 401k",
      category: "401k",
      taxType: "preTax",
      parentCategory: "Portfolio",
      ownerBirth: { year: 1990, month: 1 }, // pre-59½, would be locked if this were Retirement
      ruleOf55: {
        eligible: false,
        separationYear: null,
        source: "derived",
        knownFutureSeparationYear: null,
      },
    });
    const record = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [portfolio401k],
      indBalance: new Map([[indKey(portfolio401k), 500000]]),
      indKey,
      indBasis: new Map(),
    });
    const entry = record.byKey.get(indKey(portfolio401k))!;
    expect(entry.penaltyExposedAmount).toBe(500000);
    expect(words(entry.reason)).toBe(
      "Locked until Rule of 55 or age 59½ (currently 36)",
    );
  });

  it("excludes a Portfolio-parented account's exposure from the category aggregates entirely", () => {
    const portfolio401k = account({
      name: "Portfolio 401k",
      category: "401k",
      taxType: "preTax",
      parentCategory: "Portfolio",
      ownerBirth: { year: 1990, month: 1 },
      ruleOf55: {
        eligible: false,
        separationYear: null,
        source: "derived",
        knownFutureSeparationYear: null,
      },
    });
    const record = computeWithdrawalEligibility({
      year: 2026,
      indAccounts: [portfolio401k],
      indBalance: new Map([[indKey(portfolio401k), 500000]]),
      indKey,
      indBasis: new Map(),
    });
    // The per-account entry above shows $500,000 exposed -- but NONE of it
    // reaches the category-level aggregates, since it's excluded wholesale
    // via computeNonRetirementExclusion instead (see that function's tests
    // above). Without this gate, subtractExcluded would double-subtract
    // this account's dollars.
    expect(record.totalPenaltyExposed).toBe(0);
    expect(record.penaltyExposedTrad["401k"]).toBe(0);
    expect(record.penaltyExposedTotalStillExcluded["401k"]).toBe(0);
    expect(record.totalPenaltyExposedStillExcluded).toBe(0);
  });
});
