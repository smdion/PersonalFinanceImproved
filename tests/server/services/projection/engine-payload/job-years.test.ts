/**
 * An ended job Paycheck has no job or person for: the payload counts its pay before pre-tax money
 * and names the job and why. Invented household only.
 */
import "../../../../routers/setup-mocks";
import { describe, expect, it } from "vitest";
import { BLANK_SALARY_ENTRY } from "@/lib/db/shapes/salary-entry-defaults";
import type { PaycheckData } from "@/server/services/paycheck/paycheck-setup";
import { payloadJobYears } from "@/server/services/projection/engine-payload/job-years";

const ended = {
  id: 1,
  personId: 1,
  employerName: "Gone Co",
  startDate: "2010-01-01",
  endDate: "2026-02-28",
  isSpeculative: false,
};

describe("payloadJobYears: an ended job with no Paycheck job or person", () => {
  it("counts its pay before pre-tax money (2 monthly checks of 10,000) and names the job and why", () => {
    const entry = { ...BLANK_SALARY_ENTRY, salary: 120_000 };
    const salaries = new Map([
      [1, { ...entry, payPeriod: "monthly" as const }],
    ]);
    // Paycheck's data with neither the job nor its person.
    const paycheckData = {
      effectiveJobs: [],
      people: [],
      // eslint-disable-next-line no-restricted-syntax -- a stub: only the job and person lists are read
    } as unknown as PaycheckData;
    const years = payloadJobYears(
      [],
      [ended],
      { retirementYear: 2030, asOf: new Date(2026, 7, 14, 12) },
      salaries,
      { salaryProfileRow: null, allEarnings: [], paycheckData },
    );
    expect(years.splitMonths.firstYearWagesBefore).toEqual({ 1: 20_000 });
    expect(years.notes).toEqual([
      "The job at Gone Co (ended 2026-02-28) has no matching job or person for Paycheck to price it with, so the Projection counts its pay this year before its pre-tax money. Check the job and its person under Historical → Jobs.",
    ]);
  });
});
