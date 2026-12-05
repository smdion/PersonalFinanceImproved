/**
 * The withholding tables derived from each year's Rev. Proc. rate tables and
 * standard deduction, against the tables Pub 15-T prints: every row of both
 * columns, each status, 2024 to 2027 (48 rows a year). Inputs and expected
 * rows are both hand-keyed from the publications (`tests/fixtures/irs-published/`),
 * so a changed IRS method fails here.
 */
import { describe, expect, it } from "vitest";
import { withholdingTablesFrom } from "@/lib/pure/tax/withholding-tables";
import { PUBLISHED_2025 } from "../../fixtures/irs-published/2025";
import { PUBLISHED_2026 } from "../../fixtures/irs-published/2026";
import { PUBLISHED_2027 } from "../../fixtures/irs-published/2027";
import { PUBLISHED_2024_WITHHOLDING } from "../../fixtures/irs-published/withholding-2024";
import type { FilingStatus } from "../../fixtures/irs-published/types";

const STATUSES: readonly FilingStatus[] = ["Single", "MFJ", "HOH"];

/** Each year's inputs: the rate tables, the deduction its 15-T was built on,
 *  and whether that 15-T prints half-dollars unrounded. */
const YEARS = [
  {
    year: 2024,
    published: PUBLISHED_2024_WITHHOLDING,
    deduction: (st: FilingStatus) =>
      PUBLISHED_2024_WITHHOLDING.standardDeduction[st].value,
    unrounded: false,
  },
  {
    year: 2025,
    published: PUBLISHED_2025,
    // Pub 15-T (2025) predates OBBBA § 70102: its tables follow Rev. Proc.
    // 2024-40 § 2.15(1)'s deductions, not the restated ones.
    deduction: (st: FilingStatus) =>
      ({ Single: 15_000, MFJ: 30_000, HOH: 22_500 })[st],
    unrounded: false,
  },
  {
    year: 2026,
    published: PUBLISHED_2026,
    deduction: (st: FilingStatus) => PUBLISHED_2026.standardDeduction[st].value,
    unrounded: false,
  },
  {
    year: 2027,
    published: PUBLISHED_2027,
    deduction: (st: FilingStatus) => PUBLISHED_2027.standardDeduction[st].value,
    // The early-release draft's tables keep half-dollars and a 3-decimal base.
    unrounded: true,
  },
];

describe("withholdingTablesFrom against the published Pub 15-T", () => {
  for (const { year, published, deduction, unrounded } of YEARS)
    for (const st of STATUSES)
      it(`tax/WH-DERIVE-${year}-${st} [TAX-06] ${st} STANDARD and checkbox, every row = Pub 15-T (${year})`, () => {
        const tables = withholdingTablesFrom(
          published.rateSchedule[st].value.map((r) => ({
            threshold: r.over,
            baseTax: r.baseTax,
            rate: r.rate,
          })),
          deduction(st),
          st,
          { unrounded },
        );
        for (const kind of ["standard", "checkbox"] as const)
          expect(
            tables[kind].map((r) => ({
              atLeast: r.threshold,
              tentative: r.baseWithholding,
              rate: r.rate,
            })),
            `${year} ${st} ${kind}`,
          ).toEqual(published.withholding[st][kind].value);
      });
});

describe("withholdingTablesFrom", () => {
  const rates = [
    { threshold: 0, baseTax: 0, rate: 0.1 },
    { threshold: 10_025, baseTax: 1_002.5, rate: 0.2 },
  ];

  it("rounds a half-dollar threshold up and a base to cents, unless unrounded", () => {
    // Checkbox 20% row: 10,025 / 2 + 20,000 / 2 = 15,012.5; base 1,002.5 / 2 = 501.25.
    expect(withholdingTablesFrom(rates, 20_000, "Single").checkbox[2]).toEqual({
      rate: 0.2,
      threshold: 15_013,
      baseWithholding: 501.25,
    });
    expect(
      withholdingTablesFrom(rates, 20_000, "Single", { unrounded: true })
        .checkbox[2],
    ).toEqual({ rate: 0.2, threshold: 15_012.5, baseWithholding: 501.25 });
  });

  it("moves STANDARD up by the deduction less line 1g: 12,900 MFJ, 8,600 others", () => {
    expect(
      withholdingTablesFrom(rates, 20_000, "MFJ").standard[1]!.threshold,
    ).toBe(7_100);
    expect(
      withholdingTablesFrom(rates, 20_000, "HOH").standard[1]!.threshold,
    ).toBe(11_400);
  });

  it("a blank figure (a year being filled in) stays blank, never 0", () => {
    const blank = [{ threshold: null, baseTax: null, rate: null }] as never;
    const { standard } = withholdingTablesFrom(blank, null as never, "MFJ");
    expect(standard[1]).toEqual({
      rate: NaN,
      threshold: NaN,
      baseWithholding: NaN,
    });
  });
});
