/** `ownedReason`: why an owned account's dollars are or aren't penalty-free,
 *  from its facts and the year's partition. */
import { describe, it, expect } from "vitest";
import {
  ownedReason,
  type OwnedFacts,
} from "@/lib/pure/accounts/eligibility-reason-of";

/** The year at `currentAge`, 59½ met by it; the partition is passed apart. */
const yearAt = (
  currentAge: number,
  extra: Partial<OwnedFacts["thisYear"]> = {},
): OwnedFacts["thisYear"] => ({
  currentAge,
  age59HalfMet: currentAge >= 59.5,
  penaltyFreeAmount: 0,
  ...extra,
});

const facts = (overrides: Partial<OwnedFacts>): OwnedFacts => ({
  rule: "ira_59_half",
  isRoth: true,
  thisYear: yearAt(50),
  ruleOf55: null,
  balance: 30000,
  basis: {
    contributionBasis: 10000,
    conversionLayers: [{ year: 2024, amount: 20000 }],
    sourceYear: 2026,
    isSeeded: false,
    stale: false,
  },
  year: 2026,
  ...overrides,
});

const partly = { penaltyFreeAmount: 10000, penaltyExposedAmount: 20000 };

describe("ownedReason", () => {
  it("a Roth IRA's waiting conversion is named apart from growth", () => {
    expect(ownedReason(facts({}), { ...partly, locked: false })).toEqual({
      kind: "basis_partial",
      basis: 10000,
      growthLocked: 0,
      conversionWaiting: { amount: 20000, freeFromYear: 2029 },
    });
  });

  it("at 59½ the gate is reached, whatever the basis", () => {
    expect(
      ownedReason(facts({ thisYear: yearAt(60) }), {
        ...partly,
        locked: false,
      }),
    ).toEqual({ kind: "age_reached", gate: "age_59_half" });
  });

  it("in the year 59½ falls, the months charged before it are named", () => {
    const thisYear = yearAt(59, {
      age59HalfMet: true,
      beforeAge59Half: { share: 11 / 12, penaltyFreeAmount: 10000 },
    });
    for (const rule of ["ira_59_half", "employer_plan"] as const)
      expect(
        ownedReason(facts({ rule, thisYear }), { ...partly, locked: false }),
      ).toEqual({ kind: "age_59_half_this_year", monthsCharged: 11 });
  });

  it("a Traditional IRA before 59½ names its gate", () => {
    expect(
      ownedReason(facts({ isRoth: false }), {
        penaltyFreeAmount: 0,
        penaltyExposedAmount: 30000,
        locked: true,
      }),
    ).toEqual({ kind: "locked", gate: "age_59_half", currentAge: 50 });
  });

  it("an employer plan names its Rule of 55 separation year", () => {
    expect(
      ownedReason(
        facts({
          rule: "employer_plan",
          ruleOf55: {
            eligible: true,
            separationYear: 2025,
            source: "explicit",
            knownFutureSeparationYear: null,
          },
        }),
        { penaltyFreeAmount: 30000, penaltyExposedAmount: 0, locked: false },
      ),
    ).toEqual({ kind: "rule_of_55", separationYear: 2025 });
  });

  it("under half a cent, a reason that reads the lock is absent", () => {
    const dust = {
      penaltyFreeAmount: 0,
      penaltyExposedAmount: 0,
      locked: false,
    };
    expect(ownedReason(facts({ balance: 0.004 }), dust)).toBeUndefined();
    expect(
      ownedReason(facts({ rule: "hsa_non_medical", balance: 0.004 }), dust),
    ).toBeUndefined();
  });

  it("a type with no rule is always available", () => {
    expect(
      ownedReason(facts({ rule: "none", isRoth: false }), {
        penaltyFreeAmount: 30000,
        penaltyExposedAmount: 0,
        locked: false,
      }),
    ).toEqual({ kind: "always_available" });
  });
});
