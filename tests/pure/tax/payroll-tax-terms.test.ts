/**
 * The payroll tax a projection's gap years take from pay, read from the
 * 2026 tax data. Additional Medicare's liability threshold is IRC
 * 3101(b)(2)'s: 250,000 on a joint return, 200,000 otherwise.
 */
import { describe, expect, it } from "vitest";
import { projectionPayrollTax } from "@/lib/pure/tax/payroll-tax-terms";
import { readTaxData } from "../../helpers/tax-data";

const limits2026 = Object.fromEntries(
  Object.entries(readTaxData().years["2026"]!.limits).map(([k, v]) => [
    k,
    v.value,
  ]),
);

describe("projectionPayrollTax", () => {
  it.each([
    ["MFJ", 250_000],
    ["Single", 200_000],
    ["HOH", 200_000],
    ["QSS", 200_000],
  ] as const)("%s owes Additional Medicare past %i", (status, threshold) => {
    expect(projectionPayrollTax(limits2026, status)).toEqual({
      terms: {
        socialSecurityRate: 0.062,
        medicareRate: 0.0145,
        socialSecurityWageBase: 184_500,
        additionalMedicare: { rate: 0.009, threshold },
      },
      warnings: [],
    });
  });

  it.each(["fica_medicare_surtax_liability_mfj", "fica_medicare_surtax_rate"])(
    "leaves Additional Medicare out, with a warning, when %s is missing",
    (key) => {
      const rest = { ...limits2026 };
      delete rest[key];
      const { terms, warnings } = projectionPayrollTax(rest, "MFJ");
      expect(terms).toBeDefined();
      expect(terms?.additionalMedicare).toBeUndefined();
      expect(warnings).toHaveLength(1);
    },
  );

  it("is undefined when a Social Security or Medicare row is missing", () => {
    const { fica_medicare_rate: _, ...rest } = limits2026;
    expect(projectionPayrollTax(rest, "MFJ")).toEqual({
      terms: undefined,
      warnings: [],
    });
  });
});
