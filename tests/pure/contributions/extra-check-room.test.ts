/** A year's extra payday: the checks a row's yearly money covers, and whether the row is in an IRS
 *  limit group (the cap pass's verdict), so a check past them takes nothing from it. */
import { describe, expect, it } from "vitest";
import { extraCheckFields } from "@/lib/pure/contributions/extra-check-room";
import type { CappedContribution } from "@/lib/pure/contributions/contribution-caps";

const basis = { periodsPerYear: 26, salaryDivisor: 26, paydays: 27 };
const cap = (maxEmployee: number | null): CappedContribution => ({
  group: "401k",
  annual: 12_500,
  regularAnnual: 12_500,
  bonusAnnual: 0,
  cappedAnnual: 12_500,
  overBy: 0,
  limit: 24_500,
  maxEmployee,
  reason: null,
});
const row = (rowCap?: CappedContribution) => ({
  capPassed: true as const,
  contributionMethod: "percent_of_salary" as const,
  ...(rowCap ? { cap: rowCap, othersInGroup: 0 } : {}),
});

describe("extraCheckFields", () => {
  it("a row in a limit group, however much room is left: its covered checks, and it is limited", () => {
    expect(extraCheckFields(row(cap(24_500)), basis)).toEqual({
      extraCheck: { coveredChecks: 26, takesNothing: true },
    });
  });

  it("a limit group with no bound sized: still limited", () => {
    expect(extraCheckFields(row(cap(null)), basis)).toEqual({
      extraCheck: { coveredChecks: 26, takesNothing: true },
    });
  });

  it("a row in no limit group: its covered checks, and it takes its usual amount", () => {
    expect(extraCheckFields(row(), basis)).toEqual({
      extraCheck: { coveredChecks: 26, takesNothing: false },
    });
  });

  it("a year with no payday past the covered ones: no fields", () => {
    expect(
      extraCheckFields(row(cap(24_500)), { ...basis, paydays: 26 }),
    ).toEqual({});
  });
});
