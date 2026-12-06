import { describe, it, expect } from "vitest";
import {
  computeEmployerMatch,
  computeGroupedEmployerMatch,
  matchedSiblings,
  newMatchedSiblings,
  type GroupableMatchRow,
} from "@/lib/pure/contributions/employer-match";

describe("computeEmployerMatch", () => {
  it("returns 0 for no match type", () => {
    expect(
      computeEmployerMatch(null, 0, 0, 12000, "percent_of_salary", 10, 120000),
    ).toBe(0);
  });

  it("returns 0 for 'none' match type", () => {
    expect(
      computeEmployerMatch(
        "none",
        0,
        0,
        12000,
        "percent_of_salary",
        10,
        120000,
      ),
    ).toBe(0);
  });

  it("computes percent_of_contribution match correctly", () => {
    // 100% match up to 6% of salary
    // Employee contributes 10% ($12,000). Max match is 6% of salary.
    // Match = salary × min(empPct, maxMatchPct) × matchRate
    // = 120000 × min(0.10, 0.06) × 1.0 = 120000 × 0.06 × 1.0 = 7200
    expect(
      computeEmployerMatch(
        "percent_of_contribution",
        100,
        0.06,
        12000,
        "percent_of_salary",
        10,
        120000,
      ),
    ).toBe(7200);
  });

  it("computes percent_of_contribution without cap", () => {
    // 50% match, no cap (maxMatchPct = 0)
    // Employee contributes 10% of $120k.
    // Match = 120000 × 0.10 × 0.50 = 6000
    expect(
      computeEmployerMatch(
        "percent_of_contribution",
        50,
        0,
        12000,
        "percent_of_salary",
        10,
        120000,
      ),
    ).toBe(6000);
  });

  it("returns 0 for percent_of_contribution with zero salary", () => {
    expect(
      computeEmployerMatch(
        "percent_of_contribution",
        100,
        0.06,
        0,
        "percent_of_salary",
        10,
        0,
      ),
    ).toBe(0);
  });

  it("computes dollar_match correctly", () => {
    expect(
      computeEmployerMatch(
        "dollar_match",
        5000,
        0,
        12000,
        "percent_of_salary",
        10,
        120000,
      ),
    ).toBe(5000);
  });

  it("computes fixed_annual match correctly", () => {
    expect(
      computeEmployerMatch(
        "fixed_annual",
        3000,
        0,
        12000,
        "percent_of_salary",
        10,
        120000,
      ),
    ).toBe(3000);
  });

  // Guard for src/lib/config/display-labels/contributions.ts's EMPLOYER_MATCH_VALUE_UNIT
  // table (unit-glyph-only, no cap concept for dollar_match/fixed_annual):
  // if this ever goes false, that table's "no cap" assumption has silently
  // drifted from the calculator, and the UI would start hiding a cap field
  // that actually matters.
  it("ignores maxMatchPct entirely for dollar_match and fixed_annual", () => {
    for (const matchType of ["dollar_match", "fixed_annual"] as const) {
      const withoutCap = computeEmployerMatch(
        matchType,
        1000,
        0,
        12000,
        "percent_of_salary",
        10,
        120000,
      );
      const withCap = computeEmployerMatch(
        matchType,
        1000,
        0.5,
        12000,
        "percent_of_salary",
        10,
        120000,
      );
      expect(withCap).toBe(withoutCap);
    }
  });

  it("handles fixed_per_period contrib method for empPct calculation", () => {
    // Employee contributes $500/period (annual = $13,000 on $120k salary)
    // empPct = 13000/120000 = 0.1083
    // 100% match up to 6% = salary × min(0.1083, 0.06) × 1.0 = 7200
    expect(
      computeEmployerMatch(
        "percent_of_contribution",
        100,
        0.06,
        13000,
        "fixed_per_period",
        500,
        120000,
      ),
    ).toBe(7200);
  });
});

describe("computeGroupedEmployerMatch", () => {
  function makeRow(
    overrides: Partial<GroupableMatchRow> = {},
  ): GroupableMatchRow {
    return {
      id: 1,
      jobId: 1,
      personId: 1,
      performanceAccountId: null,
      accountType: "401k",
      parentCategory: "Retirement",
      annual: 0,
      contributionMethod: "fixed_annual",
      salary: 120000,
      employerMatchType: null,
      employerMatchValue: 0,
      employerMatchRate: null,
      employerMaxMatchPct: 0,
      employerMatchTaxTreatment: "pre_tax",
      ...overrides,
    };
  }

  it("says what share of pay gets the full match — only when the match depends on the rate", () => {
    const capped = computeGroupedEmployerMatch(
      [
        makeRow({
          id: 1,
          annual: 4800,
          employerMatchType: "percent_of_contribution",
          employerMatchValue: 100,
          employerMaxMatchPct: 0.06,
        }),
        makeRow({ id: 2, annual: 1200 }),
      ],
      {},
    );
    expect(capped.get(1)!.fullMatchShareOfPay).toBe(0.06);
    expect(capped.get(2)!.fullMatchShareOfPay).toBe(0.06);
    const flat = computeGroupedEmployerMatch(
      [
        makeRow({
          id: 3,
          annual: 1000,
          employerMatchType: "fixed_annual",
          employerMatchValue: 500,
        }),
      ],
      {},
    );
    expect(flat.get(3)!.fullMatchShareOfPay).toBeNull();
    expect(
      computeGroupedEmployerMatch([makeRow({ id: 4, annual: 1000 })], {}).get(
        4,
      )!.fullMatchShareOfPay,
    ).toBeNull();
  });

  it("matches computeEmployerMatch for a single ungrouped row (dormant case, own rate already above cap)", () => {
    // Trad 401k row alone: 10% of 120k = 12000, capped at 6% -> same result
    // whether computed per-row (old code) or combined-then-capped (new code),
    // since there's no sibling to combine with.
    const rows = [
      makeRow({
        id: 1,
        annual: 12000,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 100,
        employerMaxMatchPct: 0.06,
      }),
    ];
    const result = computeGroupedEmployerMatch(rows, {});
    // 120000 * min(0.10, 0.06) * 1.0 = 7200
    expect(result.get(1)!.matchAnnual).toBe(7200);
  });

  it("combines Roth+Traditional siblings before capping, matching real match-config precedent", () => {
    // Trad row (id 1): $12000 contribution, holds the match config.
    // Roth row (id 2): $6000 contribution, no match config of its own.
    // Combined rate = 18000/120000 = 0.15, capped at 0.06.
    // Total match = 120000 * 0.06 * 1.0 = 7200, split 2:1 by contribution share.
    const rows = [
      makeRow({
        id: 1,
        annual: 12000,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 100,
        employerMaxMatchPct: 0.06,
      }),
      makeRow({ id: 2, annual: 6000 }),
    ];
    const result = computeGroupedEmployerMatch(rows, {});
    expect(result.get(1)!.matchAnnual).toBeCloseTo(4800);
    expect(result.get(2)!.matchAnnual).toBeCloseTo(2400);
    expect(result.get(1)!.matchAnnual + result.get(2)!.matchAnnual).toBeCloseTo(
      7200,
    );
  });

  it("catches the case that would go wrong today: match config on the SMALLER-contributing sibling", () => {
    // Trad row (id 1) holds match config but only contributes $3000 (2.5%
    // of 120k) — well under the 6% cap on its own. Roth row (id 2)
    // contributes $12000 (10%) with no match config. The old per-row-only
    // computation would cap against row 1's own 2.5% (uncapped, since it's
    // below the 6% cap) and silently ignore row 2's $12000 entirely,
    // under-crediting match. The combined rate is 15000/120000 = 0.125,
    // correctly capped at 0.06.
    const rows = [
      makeRow({
        id: 1,
        annual: 3000,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 100,
        employerMaxMatchPct: 0.06,
      }),
      makeRow({ id: 2, annual: 12000 }),
    ];
    const result = computeGroupedEmployerMatch(rows, {});
    const totalMatch = result.get(1)!.matchAnnual + result.get(2)!.matchAnnual;
    // Correct: 120000 * 0.06 * 1.0 = 7200.
    // The old buggy per-row computation would have produced 120000 * 0.025
    // * 1.0 = 3000 — this assertion is the actual behavior change.
    expect(totalMatch).toBeCloseTo(7200);
  });

  it("matches a group by its lowest-id configured row when more than one carries match config, and names the rest", () => {
    const rows = [
      makeRow({
        id: 2,
        annual: 6000,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 50,
        employerMaxMatchPct: 0.03,
      }),
      makeRow({
        id: 1,
        annual: 12000,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 100,
        employerMaxMatchPct: 0.06,
      }),
    ];
    const result = computeGroupedEmployerMatch(rows, {});
    // Row 1's terms on the group's 18000 of 120000 pay: capped at 6% → 7200.
    expect(result.get(1)!.matchAnnual + result.get(2)!.matchAnnual).toBeCloseTo(
      7200,
    );
    expect(matchedSiblings(rows)).toEqual([{ used: 1, ignored: [2] }]);
  });

  it("names no group whose match config sits on one row", () => {
    const rows = [
      makeRow({
        id: 1,
        annual: 1,
        employerMatchType: "percent_of_contribution",
      }),
      makeRow({ id: 2, annual: 1 }),
    ];
    expect(matchedSiblings(rows)).toEqual([]);
  });

  it("lists a matched group as new only when no group before holds it whole", () => {
    const matched = (id: number) =>
      makeRow({ id, employerMatchType: "percent_of_contribution" });
    const plain = (id: number) => makeRow({ id });
    // New: one matched split becomes two.
    expect(
      newMatchedSiblings([matched(1), plain(2)], [matched(1), matched(2)]),
    ).toEqual([{ used: 1, ignored: [2] }]);
    // Grown: two become three.
    expect(
      newMatchedSiblings(
        [matched(1), matched(2), plain(3)],
        [matched(1), matched(2), matched(3)],
      ),
    ).toEqual([{ used: 1, ignored: [2, 3] }]);
    // Kept or shrunk: not listed.
    const stored = [matched(1), matched(2), matched(3)];
    expect(newMatchedSiblings(stored, stored)).toEqual([]);
    expect(
      newMatchedSiblings(stored, [matched(1), matched(2), plain(3)]),
    ).toEqual([]);
  });

  it("does not merge two concurrent jobs' same-accountType caps into one group", () => {
    // Same person, two different jobs, both offering a 401k with their own
    // (different) match config. Grouping by personId+accountType alone
    // would incorrectly combine these; grouping by resolved job must not.
    const rows = [
      makeRow({
        id: 1,
        jobId: 10,
        annual: 5000, // well under job 10's own cap
        salary: 100000,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 100,
        employerMaxMatchPct: 0.06,
      }),
      makeRow({
        id: 2,
        jobId: 20,
        annual: 6000, // well under job 20's own cap
        salary: 80000,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 100,
        employerMaxMatchPct: 0.08,
      }),
    ];
    const result = computeGroupedEmployerMatch(rows, {});
    // Job 10: 100000 * min(0.05, 0.06) * 1.0 = 5000
    expect(result.get(1)!.matchAnnual).toBeCloseTo(5000);
    // Job 20: 80000 * min(0.075, 0.08) * 1.0 = 6000
    expect(result.get(2)!.matchAnnual).toBeCloseTo(6000);
  });

  it("keeps two joint accounts with no job apart, by the tracked account each pays into", () => {
    const joint = (id: number, performanceAccountId: number | null) =>
      makeRow({
        id,
        jobId: null,
        personId: null,
        performanceAccountId,
        annual: 6000,
        employerMatchType: "dollar_match",
        employerMatchValue: 1000 * id,
      });
    const apart = computeGroupedEmployerMatch(
      [joint(1, 101), joint(2, 102)],
      {},
    );
    expect(apart.get(1)!.matchAnnual).toBe(1000);
    expect(apart.get(2)!.matchAnnual).toBe(2000);
    expect(matchedSiblings([joint(1, 101), joint(2, 102)])).toEqual([]);
    // Splits of one tracked account stay one group.
    expect(matchedSiblings([joint(1, 101), joint(2, 101)])).toEqual([
      { used: 1, ignored: [2] },
    ]);
    // Unlinked, the account each pays into is unknown: they keep one key.
    expect(matchedSiblings([joint(1, null), joint(2, null)])).toEqual([
      { used: 1, ignored: [2] },
    ]);
  });

  it("computes a flat dollar_match once per group, not once per row", () => {
    const rows = [
      makeRow({
        id: 1,
        annual: 12000,
        employerMatchType: "dollar_match",
        employerMatchValue: 3000,
      }),
      makeRow({ id: 2, annual: 6000 }),
    ];
    const result = computeGroupedEmployerMatch(rows, {});
    const totalMatch = result.get(1)!.matchAnnual + result.get(2)!.matchAnnual;
    expect(totalMatch).toBe(3000);
  });

  it("keeps rows with mismatched parentCategory in separate (unfixed, per-row) groups", () => {
    const rows = [
      makeRow({
        id: 1,
        annual: 3000,
        parentCategory: "Retirement",
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 100,
        employerMaxMatchPct: 0.06,
      }),
      makeRow({ id: 2, annual: 12000, parentCategory: "Portfolio" }),
    ];
    const result = computeGroupedEmployerMatch(rows, {});
    // Not combined — row 1 capped against only its own 2.5% (uncapped).
    // 120000 * 0.025 * 1.0 = 3000, and row 2 gets nothing (no match config,
    // and it's in a different group so it never sees row 1's config).
    expect(result.get(1)!.matchAnnual).toBeCloseTo(3000);
    expect(result.get(2)!.matchAnnual).toBe(0);
  });

  it("gives every row in a group the winning row's employerMatchTaxTreatment, never its own", () => {
    const rows = [
      makeRow({
        id: 1,
        annual: 12000,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 100,
        employerMaxMatchPct: 0.06,
        employerMatchTaxTreatment: "tax_free", // e.g. a real Roth-match plan
      }),
      // Sibling's OWN field says pre_tax — must be overridden by the group's
      // winning config, since match tax character is a plan property.
      makeRow({ id: 2, annual: 6000, employerMatchTaxTreatment: "pre_tax" }),
    ];
    const result = computeGroupedEmployerMatch(rows, {});
    expect(result.get(1)!.employerMatchTaxTreatment).toBe("tax_free");
    expect(result.get(2)!.employerMatchTaxTreatment).toBe("tax_free");
  });

  it("throws when grouped rows resolve to different salaries", () => {
    const rows = [
      makeRow({
        id: 1,
        annual: 12000,
        salary: 120000,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 100,
        employerMaxMatchPct: 0.06,
      }),
      makeRow({ id: 2, annual: 6000, salary: 90000 }),
    ];
    expect(() => computeGroupedEmployerMatch(rows, {})).toThrow(
      /resolved to different salaries/,
    );
  });

  it("reports the full match available at the plan's cap", () => {
    // 4% of 120k contributed, 100% match up to 6%: captured 4,800 of 7,200.
    const rows = [
      makeRow({
        id: 1,
        annual: 4800,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 100,
        employerMaxMatchPct: 0.06,
      }),
    ];
    const result = computeGroupedEmployerMatch(rows, {}).get(1)!;
    expect(result.matchAnnual).toBeCloseTo(4800);
    expect(result.matchAvailableAnnual).toBeCloseTo(7200);
  });

  it("full match equals the captured match once contributions pass the cap", () => {
    const rows = [
      makeRow({
        id: 1,
        annual: 12000,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 50,
        employerMaxMatchPct: 0.06,
      }),
    ];
    const result = computeGroupedEmployerMatch(rows, {}).get(1)!;
    expect(result.matchAvailableAnnual).toBeCloseTo(result.matchAnnual);
    expect(result.matchAvailableAnnual).toBeCloseTo(3600);
  });

  it("splits the full match across Roth/Traditional siblings like the match", () => {
    const rows = [
      makeRow({
        id: 1,
        annual: 2400,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 100,
        employerMaxMatchPct: 0.06,
      }),
      makeRow({ id: 2, annual: 2400 }),
    ];
    const result = computeGroupedEmployerMatch(rows, {});
    expect(result.get(1)!.matchAvailableAnnual).toBeCloseTo(3600);
    expect(result.get(2)!.matchAvailableAnnual).toBeCloseTo(3600);
  });

  describe("pay over the 401(a)(17) limit", () => {
    const limits = { "401k_compensation_limit": 300_000 };
    const over = (overrides: Partial<GroupableMatchRow> = {}) =>
      makeRow({
        salary: 400_000,
        annual: 20_000,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: 100,
        employerMaxMatchPct: 0.06,
        ...overrides,
      });

    it("matches on the pay the plan counts: 6% × 300,000 = 18,000, not 24,000", () => {
      // 20,000 is 6.67% of 300,000, past the 6% cap.
      const r = computeGroupedEmployerMatch([over()], limits).get(1)!;
      expect(r.matchAnnual).toBeCloseTo(18_000, 6);
      expect(r.matchAvailableAnnual).toBeCloseTo(18_000, 6);
      // The full match takes 18,000 in: 4.5% of the 400,000 salary.
      expect(r.fullMatchShareOfPay).toBeCloseTo(0.045, 9);
    });

    it("reads the contribution's share of the capped pay: 15,000 is 5% of 300,000", () => {
      const r = computeGroupedEmployerMatch(
        [over({ annual: 15_000 })],
        limits,
      ).get(1)!;
      expect(r.matchAnnual).toBeCloseTo(15_000, 6);
    });

    it("counts all of pay where the year keys no limit, or the plan has none (HSA)", () => {
      expect(
        computeGroupedEmployerMatch([over()], {}).get(1)!.matchAnnual,
      ).toBeCloseTo(20_000, 6);
      expect(
        computeGroupedEmployerMatch([over({ accountType: "hsa" })], limits).get(
          1,
        )!.matchAnnual,
      ).toBeCloseTo(20_000, 6);
    });

    it("reads a percent election on the pay the plan counts: 5% × 300,000 = 15,000, not 20,000 ÷ 300,000", () => {
      // The row's yearly amount is 5% of the whole 400,000 salary (20,000);
      // the plan counts 5% of 300,000. The full match is still at 6% of pay.
      const r = computeGroupedEmployerMatch(
        [over({ contributionMethod: "percent_of_salary" })],
        limits,
      ).get(1)!;
      expect(r.matchAnnual).toBeCloseTo(15_000, 6);
      expect(r.matchAvailableAnnual).toBeCloseTo(18_000, 6);
      expect(r.fullMatchShareOfPay).toBe(0.06);
    });

    it("leaves pay under the limit as it is", () => {
      const r = computeGroupedEmployerMatch(
        [over({ salary: 250_000, annual: 25_000 })],
        limits,
      ).get(1)!;
      expect(r.matchAnnual).toBeCloseTo(15_000, 6);
      expect(r.fullMatchShareOfPay).toBe(0.06);
    });
  });
});
