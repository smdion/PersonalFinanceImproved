/**
 * column-bounds.ts: a write input's numeric fields held to their PostgreSQL
 * column, whichever dialect's table names it.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod/v4";
import * as pg from "@/lib/db/schema-pg";
import * as sqlite from "@/lib/db/schema-sqlite";
import { fitsColumnsOf, overflowsColumn } from "@/lib/db/column-bounds";

const input = (table: typeof pg.debts | typeof sqlite.debts) =>
  z
    .object({
      balance: z.string(),
      interestRate: z.string().nullable().optional(),
      name: z.string(),
    })
    .superRefine(fitsColumnsOf(table));

describe("fitsColumnsOf", () => {
  // balance is numeric(14,2) (twelve whole digits); interest_rate (8,6) (two).
  for (const [dialect, table] of [
    ["PostgreSQL", pg.debts],
    ["SQLite", sqlite.debts],
  ] as const)
    it(`refuses each field past its column, at its key (${dialect}'s table)`, () => {
      const schema = input(table);
      expect(
        schema.safeParse({
          balance: "999999999999.99",
          interestRate: "99.999999",
          name: "1e99",
        }).success,
      ).toBe(true);
      const refused = schema.safeParse({
        balance: "1000000000000",
        interestRate: "100",
        name: "Car",
      });
      expect(refused.success).toBe(false);
      expect(
        refused.error?.issues.map((i) => [i.path.join("."), i.message]),
      ).toEqual([
        ["balance", "Too large: at most 12 digits before the decimal point"],
        [
          "interestRate",
          "Too large: at most 2 digits before the decimal point",
        ],
      ]);
    });

  it("passes absent and non-numeric values to the field's own check", () => {
    const schema = input(pg.debts);
    expect(
      schema.safeParse({ balance: "", interestRate: null, name: "Car" })
        .success,
    ).toBe(true);
    expect(overflowsColumn(pg.debts.balance as never, "abc")).toBe(false);
    expect(overflowsColumn(pg.debts.balance as never, undefined)).toBe(false);
  });

  it("reads a number as its column rounds it", () => {
    const rate = pg.debts.interestRate as never;
    expect(overflowsColumn(rate, 99.9999994)).toBe(false);
    expect(overflowsColumn(rate, 99.9999996)).toBe(true);
    expect(overflowsColumn(rate, -100)).toBe(true);
  });

  // A double holds 999999999999.995 as 999999999999.99499…, which rounds
  // down to two places; PostgreSQL rounds the text sent, up, past 12 digits.
  it("reads a value at the limit by its digits, not as a float", () => {
    const balance = pg.debts.balance as never;
    expect(overflowsColumn(balance, "999999999999.995")).toBe(true);
    expect(overflowsColumn(balance, 999_999_999_999.995)).toBe(true);
    expect(overflowsColumn(balance, "-999999999999.995")).toBe(true);
    expect(overflowsColumn(balance, "999999999999.9949999")).toBe(false);
    expect(overflowsColumn(balance, " 1e11 ")).toBe(false);
    expect(overflowsColumn(balance, "1e12")).toBe(true);
    const rate = pg.contributionAccounts.employerMatchRate as never;
    expect(overflowsColumn(rate, "999999.9999995")).toBe(true);
    expect(overflowsColumn(rate, "999999.99999949999")).toBe(false);
  });
});
