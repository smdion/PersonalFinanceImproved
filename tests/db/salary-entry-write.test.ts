/**
 * A Salary Profile entry as a save writes it: each number bounded, each
 * dollar amount in whole cents (RULES § Pure Business Logic Boundary, rule
 * 6). The stored-read schema keeps reading what an older version wrote.
 */
import { describe, it, expect } from "vitest";
import { salaryEntrySchema } from "@/lib/db/shapes/json-schemas";
import {
  salaryEntryWriteSchema,
  yearlyGrowthWriteSchema,
} from "@/lib/db/shapes/salary-entry-write";
import { salaryEntry } from "../helpers/salary-entry";

const routing = (overrides: Record<string, unknown>) => ({
  rules: [{ from: "2026-01", to: null, splits: [{ goalId: 1, pct: 100 }] }],
  ...overrides,
});

describe("salaryEntryWriteSchema", () => {
  it("rounds each dollar amount to whole cents", () => {
    const parsed = salaryEntryWriteSchema.parse({
      ...salaryEntry({
        salary: 85_000.005,
        additionalFedWithholding: 12.345,
        otherEarnings: { "3": 40.126 },
      }),
      bonusOverride: 1_000.004,
    });
    expect(parsed.salary).toBe(85_000.01);
    expect(parsed.bonusOverride).toBe(1_000);
    expect(parsed.additionalFedWithholding).toBe(12.35);
    expect(parsed.otherEarnings).toEqual({ "3": 40.13 });
  });

  it("keeps a rate or a multiplier as sent", () => {
    const parsed = salaryEntryWriteSchema.parse(
      salaryEntry({ bonusPercent: 0.1234, bonusMultiplier: 1.255 }),
    );
    expect(parsed.bonusPercent).toBe(0.1234);
    expect(parsed.bonusMultiplier).toBe(1.255);
  });

  it.each([
    ["salary", { salary: 1e15 }],
    ["salary", { salary: -1 }],
    ["bonusPercent", { bonusPercent: 10.01 }],
    ["bonusMultiplier", { bonusMultiplier: 100.5 }],
    ["budgetPeriodsPerMonth", { budgetPeriodsPerMonth: 32 }],
    ["additionalFedWithholding", { additionalFedWithholding: 1e15 }],
  ])("refuses %s past its range", (field, overrides) => {
    const result = salaryEntryWriteSchema.safeParse(salaryEntry(overrides));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual([field]);
  });

  it.each([
    ["an amount past its range", 1e15],
    ["an amount below zero", -1],
    ["a year past zYear", { amount: 5_000, year: 2101 }],
    ["a year that isn't whole", { amount: 5_000, year: 2026.5 }],
    ["an unknown key", { amount: 5_000, year: 2026, note: 1 }],
  ])("refuses a set bonus with %s", (_, bonusOverride) => {
    const result = salaryEntryWriteSchema.safeParse({
      ...salaryEntry(),
      bonusOverride,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe("bonusOverride");
  });

  it("takes a set bonus as an amount alone or with its year, to the cent", () => {
    const write = (bonusOverride: unknown) =>
      salaryEntryWriteSchema.parse({ ...salaryEntry(), bonusOverride })
        .bonusOverride;
    expect(write(4_000.005)).toBe(4_000.01);
    expect(write({ amount: 4_000.004, year: 2025 })).toEqual({
      amount: 4_000,
      year: 2025,
    });
    expect(write(null)).toBeNull();
  });

  it("refuses a key the entry doesn't have, as the stored shape does", () => {
    expect(
      salaryEntryWriteSchema.safeParse({ ...salaryEntry(), extra: 1 }).success,
    ).toBe(false);
  });

  it("bounds the extra-paycheck routing's numbers", () => {
    const write = (r: Record<string, unknown>) =>
      salaryEntryWriteSchema.safeParse(
        salaryEntry({ extraPaycheckRouting: routing(r) as never }),
      ).success;
    expect(write({})).toBe(true);
    expect(write({ baseYear: 1800 })).toBe(false);
    expect(write({ baseNetPayPerCheck: 1e15 })).toBe(false);
    expect(
      write({
        rules: [
          { from: "2026-01", to: null, splits: [{ goalId: 1, pct: 101 }] },
        ],
      }),
    ).toBe(false);
    expect(
      write({ yearlyGrowth: { "2027": { type: "pct", value: 1001 } } }),
    ).toBe(false);
  });

  it("a stored entry past these ranges still reads", () => {
    expect(
      salaryEntrySchema.safeParse(
        salaryEntry({ salary: 1e15, bonusMultiplier: 500 }),
      ).success,
    ).toBe(true);
  });
});

describe("yearlyGrowthWriteSchema", () => {
  it("rounds a dollar amount to cents and keeps a percent as sent", () => {
    const dollar = { type: "dollar", value: 3.125 } as const;
    const pct = { type: "pct", value: 3.125 } as const;
    expect(yearlyGrowthWriteSchema.parse(dollar)).toEqual({
      ...dollar,
      value: 3.13,
    });
    expect(yearlyGrowthWriteSchema.parse(pct)).toEqual(pct);
  });

  it("refuses a percent outside -100% to 1000%", () => {
    expect(
      yearlyGrowthWriteSchema.safeParse({ type: "pct", value: -101 }).success,
    ).toBe(false);
  });
});
