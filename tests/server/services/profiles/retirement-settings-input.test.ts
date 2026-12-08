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
import {
  MAX_POST_RETIREMENT_RAISE,
  MAX_TAX_MULTIPLIER,
  MIN_POST_RETIREMENT_RAISE,
} from "@/lib/constants";

/** Columns the upsert doesn't take: the row id, and the distribution tax
 *  rates, which only a copied or restored row carries. */
const NOT_UPSERTED = [
  "id",
  "distributionTaxRateTraditional",
  "distributionTaxRateRoth",
  "distributionTaxRateHsa",
  "distributionTaxRateBrokerage",
];

/** Keys the upsert takes and writes to the person's per-person row. */
const TO_PERSON_ROW = ["salaryAnnualIncrease"];

const inputKeys = Object.keys(retirementSettingsInput.shape)
  .filter((k) => !TO_PERSON_ROW.includes(k))
  .sort();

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

  it("names only per-person columns as written to the per-person row", () => {
    const columns = Object.keys(getTableColumns(pg.retirementProfilePeople));
    expect(TO_PERSON_ROW.filter((c) => !columns.includes(c))).toEqual([]);
  });

  it("takes a tax multiplier from 0 through MAX_TAX_MULTIPLIER, and refuses one outside", () => {
    const fits = (taxMultiplier: string) =>
      retirementSettingsInput.shape.taxMultiplier.safeParse(taxMultiplier)
        .success;
    expect(fits("0")).toBe(true);
    expect(fits(String(MAX_TAX_MULTIPLIER))).toBe(true);
    expect(fits(String(MAX_TAX_MULTIPLIER + 0.01))).toBe(false);
    expect(fits("-0.5")).toBe(false);
  });

  it("takes a post-retirement raise within the engine's range or blank, and refuses one outside", () => {
    const fits = (raise: string | null) =>
      retirementSettingsInput.shape.postRetirementInflation.safeParse(raise)
        .success;
    expect(fits(null)).toBe(true);
    expect(fits(String(MIN_POST_RETIREMENT_RAISE))).toBe(true);
    expect(fits("0.02")).toBe(true);
    expect(fits(String(MAX_POST_RETIREMENT_RAISE))).toBe(true);
    expect(fits("0.21")).toBe(false);
    expect(fits("-0.11")).toBe(false);
    expect(fits("2")).toBe(false);
  });

  it("names only real columns as not upserted", () => {
    const columns = Object.keys(getTableColumns(pg.retirementSettings));
    expect(NOT_UPSERTED.filter((c) => !columns.includes(c))).toEqual([]);
  });
});
