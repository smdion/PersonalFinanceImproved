/**
 * resolveTaxYear reads a stored withholding table the engine prices tax on:
 * a negative rate (a hand-edited table) reads as 0% with a note, and the
 * stored rows are kept as they are.
 */
import { describe, expect, it } from "vitest";
import {
  taxDataBrackets,
  taxDataLimitMap,
  taxDataLimits,
  taxDataWithholding,
} from "../../helpers/tax-data";
import { resolveTaxYear } from "@/lib/pure/tax/resolve-tax-year";
import type { TaxParamsRowSets } from "@/lib/pure/tax/resolve-tax-params";

function resolve(
  withholding: TaxParamsRowSets["withholdingBrackets"],
  asOfYear = Math.max(...withholding.map((r) => r.taxYear)),
) {
  const years = [...new Set(withholding.map((r) => r.taxYear))];
  return resolveTaxYear(
    "MFJ",
    [],
    null,
    years.map((taxYear) => ({ taxYear, version: 1 })),
    taxDataLimits(),
    withholding,
    taxDataBrackets("ltcg") as TaxParamsRowSets["ltcgBrackets"],
    taxDataBrackets("irmaa") as TaxParamsRowSets["irmaaBrackets"],
    years.map((taxYear) => ({ taxYear, amounts: { "1": 15650, "2": 21150 } })),
    asOfYear,
  );
}

describe("resolveTaxYear — the stored years before the newest", () => {
  const stored = taxDataWithholding();
  const storedYears = [...new Set(stored.map((r) => r.taxYear))].sort();
  const newest = storedYears.at(-1)!;
  const before = newest - 1;

  it("resolves each stored year from the as-of year on, oldest first", () => {
    const { earlierTaxYears, latestTaxYear } = resolve(stored, before - 1);
    expect(latestTaxYear).toBe(newest);
    expect(earlierTaxYears.map((y) => y.latestTaxYear)).toEqual([
      before - 1,
      before,
    ]);
    const limits = earlierTaxYears[1]!.limitsMap;
    expect(limits["standard_deduction_mfj"]).toBe(
      taxDataLimitMap().get(`${before}:standard_deduction_mfj`),
    );
  });

  it("has none when the as-of year is the newest", () => {
    expect(resolve(stored, newest).earlierTaxYears).toEqual([]);
  });

  it("reads a table a year lacks from that table's newest earlier year", () => {
    const withoutBefore = stored.filter((r) => r.taxYear !== before);
    const { earlierTaxYears } = resolve(withoutBefore, before);
    // Limits still store `before`; its withholding comes from the year
    // before it (sectionFallback).
    expect(earlierTaxYears.map((y) => y.latestTaxYear)).toEqual([before]);
    expect(earlierTaxYears[0]!.sectionYears?.withholding).toBe(before - 1);
  });
});

describe("resolveTaxYear — an earlier stored year missing a key its tables need", () => {
  const stored = taxDataWithholding();
  const newest = Math.max(...stored.map((r) => r.taxYear));
  const before = newest - 1;
  const years = [...new Set(stored.map((r) => r.taxYear))];
  const withoutKey = (key: string) =>
    resolveTaxYear(
      "MFJ",
      [],
      null,
      years.map((taxYear) => ({ taxYear, version: 1 })),
      taxDataLimits().filter(
        (r) => !(r.taxYear === before && r.limitType === key),
      ),
      stored,
      taxDataBrackets("ltcg") as TaxParamsRowSets["ltcgBrackets"],
      taxDataBrackets("irmaa") as TaxParamsRowSets["irmaaBrackets"],
      years.map((taxYear) => ({
        taxYear,
        amounts: { "1": 15650, "2": 21150 },
      })),
      before,
    );

  it.each(["qcd_annual_limit", "standard_deduction_mfj"])(
    "%s: reads the next newer stored year's, with a warning naming the year and key",
    (key) => {
      const { earlierTaxYears, missingLimitsWarning } = withoutKey(key);
      expect(earlierTaxYears[0]!.latestTaxYear).toBe(before);
      expect(earlierTaxYears[0]!.limitsMap[key]).toBe(
        taxDataLimitMap().get(`${newest}:${key}`),
      );
      expect(missingLimitsWarning).toEqual([
        expect.stringMatching(
          new RegExp(`^The ${before} tax data has no .*; the ${newest} figure`),
        ),
      ]);
    },
  );
});

describe("resolveTaxYear — withholding table rates", () => {
  it("passes a valid table through unchanged, with no note", () => {
    const { bracketData, rateNotes } = resolve(taxDataWithholding());
    expect(bracketData.every((b) => b.rate >= 0)).toBe(true);
    expect(rateNotes).toEqual([]);
  });

  it("reads a negative rate as 0% with a note, keeping the stored row", () => {
    const stored = taxDataWithholding().map((r) =>
      r.filingStatus === "MFJ" && !r.w4Checkbox
        ? {
            ...r,
            brackets: r.brackets.map((b, i) =>
              i === 1 ? { ...b, rate: -0.1 } : b,
            ),
          }
        : r,
    );
    const { bracketData, rateNotes, latestTaxYear } = resolve(stored);
    const storedTable = stored.find(
      (r) =>
        r.taxYear === latestTaxYear &&
        r.filingStatus === "MFJ" &&
        !r.w4Checkbox,
    )!.brackets;

    expect(bracketData[1]!.rate).toBe(0);
    expect(bracketData[1]!.threshold).toBe(storedTable[1]!.threshold);
    expect(bracketData[2]).toEqual(storedTable[2]);
    expect(storedTable[1]!.rate).toBe(-0.1);
    expect(rateNotes).toHaveLength(1);
    expect(rateNotes[0]).toContain("negative rate");
    expect(rateNotes[0]).toContain("Settings → Reference Data");
  });
});
