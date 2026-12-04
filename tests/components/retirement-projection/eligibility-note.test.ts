/** The retirement table's per-account eligibility note words the engine's
 *  facts: the reason, the row's basis and growth drawn, and what is penalized. */
import { describe, it, expect } from "vitest";
import { buildEligibilityNote } from "@/components/retirement-projection/table/account-notes";
import type {
  AccountYearDraw,
  IndividualAccountYearBalance,
} from "@/lib/pure/accounts/account-balances.types";
import type { EligibilityReason } from "@/lib/config/eligibility-reason";
import { accountIdKeyOf } from "@/lib/pure/accounts/account-part";

const rothIra = (
  reason: EligibilityReason,
  withdrawal: number,
  extra: {
    eligibilityLocked?: boolean;
    penalized?: AccountYearDraw["penalized"];
    basisDrawn?: number;
    /** The engine's taxable growth; all of the growth unless given. */
    taxableGrowth?: number;
  } = {},
): IndividualAccountYearBalance => {
  const basisDrawn = extra.basisDrawn ?? 1000;
  const growthDrawn = withdrawal - basisDrawn;
  return {
    accountKey: accountIdKeyOf({
      performanceAccountId: 1,
      category: "ira",
      taxType: "taxFree",
    }),
    name: "Roth IRA",
    category: "ira",
    taxType: "taxFree",
    balance: 20000,
    contribution: 0,
    employerMatch: 0,
    growth: 0,
    draw: {
      withdrawal,
      eligibilityLocked: extra.eligibilityLocked ?? false,
      reason,
      ...(extra.penalized ? { penalized: extra.penalized } : {}),
    },
    roth: {
      basisRemaining: 59000,
      drawn: {
        basis: basisDrawn,
        growth: growthDrawn,
        taxableGrowth: extra.taxableGrowth ?? growthDrawn,
      },
    },
  };
};
const note = (ia: IndividualAccountYearBalance) =>
  buildEligibilityNote(ia, { year: 2040 }, (v) => v);

describe("buildEligibilityNote", () => {
  it("one basis figure: the reason's, not the row's tracked basis", () => {
    expect(
      note(rothIra({ kind: "basis_remaining", basis: 10000 }, 1000)),
    ).toEqual({
      note: "Eligible — $10,000.00 basis remaining, always penalty-free · basis $1,000.00 drawn",
      noteLocked: false,
    });
  });

  it("growth drawn before 59½ is taxable, and penalized as the engine states", () => {
    expect(
      note(
        rothIra({ kind: "basis_remaining", basis: 10000 }, 1500, {
          penalized: { amount: 500, conversions: [] },
        }),
      ).note,
    ).toBe(
      "Partially eligible — $10,000.00 basis remaining, always penalty-free · basis $1,000.00 + growth $500.00 drawn, growth taxable (under 59½) · $500.00 penalized (under 59½)",
    );
  });

  it("age 59½ reached: growth the engine doesn't tax is not flagged", () => {
    expect(
      note(
        rothIra({ kind: "age_reached", gate: "age_59_half" }, 1500, {
          taxableGrowth: 0,
        }),
      ).note,
    ).toBe(
      "Eligible — age 59½ or older · basis $1,000.00 + growth $500.00 drawn",
    );
  });

  it("the Rule of 55 under 59½ lifts the penalty, not the tax: growth is taxable, not penalized", () => {
    expect(
      note(rothIra({ kind: "rule_of_55", separationYear: 2038 }, 1500)).note,
    ).toBe(
      "Eligible — Rule of 55 met (separated 2038) · basis $1,000.00 + growth $500.00 drawn, growth taxable (under 59½)",
    );
  });

  it("the Rule of 55 past 59½ (the reason stays rule_of_55): growth the engine doesn't tax is not flagged", () => {
    expect(
      note(
        rothIra({ kind: "rule_of_55", separationYear: 2026 }, 1500, {
          taxableGrowth: 0,
        }),
      ).note,
    ).toBe(
      "Eligible — Rule of 55 met (separated 2026) · basis $1,000.00 + growth $500.00 drawn",
    );
  });

  it("a draw from a conversion in its five years is penalized, and the conversion named apart", () => {
    // 50,000 held: 15,000 penalty-free (contributions and seasoned
    // conversions); the 25,000 draw takes 10,000 of 2024's conversion.
    const reason: EligibilityReason = {
      kind: "basis_partial",
      basis: 15000,
      growthLocked: 15000,
      conversionWaiting: { amount: 20000, freeFromYear: 2029 },
    };
    expect(
      note(
        rothIra(reason, 25000, {
          basisDrawn: 25000,
          penalized: {
            amount: 10000,
            conversions: [{ year: 2024, taken: 10000 }],
          },
        }),
      ).note,
    ).toBe(
      "Partially eligible — $15,000.00 basis penalty-free, $15,000.00 growth locked until 59½; $20,000.00 converted in the last five years, the first frees in 2029 · basis $25,000.00 drawn · $10,000.00 penalized (under 59½) · drawn within five years of conversion: $10,000.00 (2024)",
    );
  });

  it("a Roth 401(k)'s penalized amount and its conversion share are separate clauses", () => {
    // ret/W5's draw: 10,000 penalized, 2,000 of the basis portion from 2024's conversion.
    expect(
      note(
        rothIra(
          { kind: "locked", gate: "rule_of_55_or_age", currentAge: 50 },
          10000,
          {
            eligibilityLocked: true,
            basisDrawn: 2000,
            penalized: {
              amount: 10000,
              conversions: [{ year: 2024, taken: 2000 }],
            },
          },
        ),
      ).note,
    ).toBe(
      "Locked until Rule of 55 or age 59½ (currently 50) · basis $2,000.00 + growth $8,000.00 drawn, growth taxable (under 59½) · $10,000.00 penalized (under 59½) · drawn within five years of conversion: $2,000.00 (2024)",
    );
  });

  it("two conversions in their clocks are each named, oldest first", () => {
    expect(
      note(
        rothIra({ kind: "no_basis" }, 8000, {
          basisDrawn: 8000,
          penalized: {
            amount: 8000,
            conversions: [
              { year: 2037, taken: 3000 },
              { year: 2038, taken: 5000 },
            ],
          },
        }),
      ).note,
    ).toContain(
      "$8,000.00 penalized (under 59½) · drawn within five years of conversion: $3,000.00 (2037), $5,000.00 (2038)",
    );
  });

  // In real dollars the reason's dollars are deflated like the rest of the
  // line (here ÷2).
  it("a partial basis reason and the penalized draw show real dollars", () => {
    const real = buildEligibilityNote(
      rothIra(
        { kind: "basis_partial", basis: 10000, growthLocked: 4000 },
        3000,
        {
          basisDrawn: 3000,
          penalized: {
            amount: 2000,
            conversions: [{ year: 2038, taken: 2000 }],
          },
        },
      ),
      { year: 2040 },
      (v) => v / 2,
    );
    expect(real.note).toContain("$5,000.00 basis penalty-free");
    expect(real.note).toContain("$2,000.00 growth locked");
    expect(real.note).toContain(
      "$1,000.00 penalized (under 59½) · drawn within five years of conversion: $1,000.00 (2038)",
    );
    expect(real.note).not.toContain("$10,000.00");
  });

  it("a locked account shows its reason and is marked locked", () => {
    expect(
      note(
        rothIra({ kind: "locked", gate: "age_59_half", currentAge: 52 }, 1000, {
          eligibilityLocked: true,
        }),
      ),
    ).toEqual({
      note: "Locked until age 59½ (currently 52) · basis $1,000.00 drawn",
      noteLocked: true,
    });
  });
});
