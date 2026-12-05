/**
 * `retirementSettingsInput` lists the `retirement_settings` columns by hand.
 * The table is the one source: every column is in the upsert schema or
 * named below as one the upsert never writes, and the schema holds no key
 * the table lacks, in both dialects.
 */
import "../../../routers/setup-mocks";
import { describe, it, expect } from "vitest";
import { getTableColumns } from "drizzle-orm";
import * as pg from "@/lib/db/schema-pg";
import * as sqlite from "@/lib/db/schema-sqlite";
import { retirementSettingsInput } from "@/server/services/profiles/retirement-settings";

/** Columns the upsert doesn't take: the row id, the distribution tax
 *  rates, which only a copied or restored row carries, and the Rule of 55
 *  copy, which nothing reads (the per-person row holds the setting). */
const NOT_UPSERTED = [
  "id",
  "ruleOf55Override",
  "distributionTaxRateTraditional",
  "distributionTaxRateRoth",
  "distributionTaxRateHsa",
  "distributionTaxRateBrokerage",
];

const inputKeys = Object.keys(retirementSettingsInput.shape).sort();

describe("retirementSettingsInput against the retirement_settings table", () => {
  it.each([
    ["PostgreSQL", pg.retirementSettings],
    ["SQLite", sqlite.retirementSettings],
  ] as const)(
    "%s: the schema takes exactly the table's columns",
    (_, table) => {
      const columns = Object.keys(getTableColumns(table))
        .filter((c) => !NOT_UPSERTED.includes(c))
        .sort();
      expect(inputKeys).toEqual(columns);
    },
  );

  it("names only real columns as not upserted", () => {
    const columns = Object.keys(getTableColumns(pg.retirementSettings));
    expect(NOT_UPSERTED.filter((c) => !columns.includes(c))).toEqual([]);
  });
});
