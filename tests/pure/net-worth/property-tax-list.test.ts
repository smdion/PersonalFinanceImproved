/**
 * The property tax list: stored rows, plus a year-end history figure for each
 * year that has no stored row. A stored year hides only its own history year.
 */
import { describe, it, expect } from "vitest";
import {
  propertyTaxRowKey,
  propertyTaxYearLabel,
  withHistoryYears,
} from "@/lib/pure/net-worth/property-tax-list";

const history = (year: number, taxAmount: number) => ({
  id: null,
  loanId: null,
  year,
  taxAmount,
});

describe("withHistoryYears", () => {
  it("keeps every history year when nothing is stored", () => {
    expect(
      withHistoryYears([], [history(2020, 3200), history(2019, 3100)]),
    ).toEqual([history(2020, 3200), history(2019, 3100)]);
  });

  it("a stored year hides its own history year and no other, newest first", () => {
    const stored = [{ id: 7, loanId: 1, year: 2020, taxAmount: 3300 }];
    expect(
      withHistoryYears(stored, [
        history(2021, 3400),
        history(2020, 3200),
        history(2019, 3100),
      ]),
    ).toEqual([history(2021, 3400), stored[0], history(2019, 3100)]);
  });

  it("keeps two loans' stored rows for one year", () => {
    const stored = [
      { id: 7, loanId: 1, year: 2020, taxAmount: 3300 },
      { id: 8, loanId: 2, year: 2020, taxAmount: 900 },
    ];
    expect(withHistoryYears(stored, [history(2020, 3200)])).toEqual(stored);
  });
});

describe("propertyTaxRowKey", () => {
  it("never gives a stored row and a history year one key", () => {
    expect(propertyTaxRowKey({ id: 2019, year: 2020 })).not.toBe(
      propertyTaxRowKey({ id: null, year: 2019 }),
    );
  });
});

describe("propertyTaxYearLabel", () => {
  const loans = [
    { id: 1, name: "First Loan", firstPaymentDate: "2010-03-01" },
    { id: 2, name: "Refinance", firstPaymentDate: "2019-07-01" },
  ];

  it("names a stored row's loan once there are two loans", () => {
    expect(propertyTaxYearLabel({ loanId: 2, year: 2020 }, loans)).toBe(
      "2020 · Refinance",
    );
    expect(propertyTaxYearLabel({ loanId: 2, year: 2019 }, loans)).toBe(
      "2019 · Refinance",
    );
  });

  it("names no loan for a year before the loan's first payment (a history year saved under it)", () => {
    expect(propertyTaxYearLabel({ loanId: 2, year: 2012 }, loans)).toBe("2012");
  });

  it("shows the year alone for one loan, a history year, or loans not loaded", () => {
    const oneLoan = [
      { id: 1, name: "First Loan", firstPaymentDate: "2010-03-01" },
    ];
    expect(propertyTaxYearLabel({ loanId: 1, year: 2020 }, oneLoan)).toBe(
      "2020",
    );
    expect(propertyTaxYearLabel({ loanId: null, year: 2019 }, loans)).toBe(
      "2019",
    );
    expect(propertyTaxYearLabel({ loanId: 1, year: 2020 }, undefined)).toBe(
      "2020",
    );
  });
});
