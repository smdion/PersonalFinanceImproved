/** This year's household return, as the Taxes page shows it. */
import type * as schema from "@/lib/db/schema";
import {
  filingRules,
  parseReturnFilingStatus,
} from "@/lib/config/filing-status";
import { reachesAgeRule } from "@/lib/pure/household/age";
import { calendarYear } from "@/lib/utils/date";
import { medicareLiabilityKey } from "@/lib/config/tax-params";
import { returnDeductionTerms } from "@/lib/pure/tax/return-deductions";
import { calculateHouseholdTax } from "@/lib/pure/tax/tax";
import { liabilityBracketInput } from "@/server/services/paycheck/liability-bracket-input";

type Earnings = Parameters<typeof calculateHouseholdTax>[0]["people"][number];

/** Federal tax on the earners' combined wages under the return's filing status, with the 65+
 *  deductions of the people on it (ages and the senior deduction's window in the year being
 *  priced, not the tables'), FICA per person; null without that status's standard table. */
export function householdReturnTax(
  results: { person: { dateOfBirth: string }; earnings: Earnings | null }[],
  filingStatus: string,
  allBrackets: (typeof schema.taxBrackets.$inferSelect)[],
  limitsMap: Map<string, number>,
  limitsRecord: Record<string, number>,
  pricedYear: number,
  /** Collects the withholding table it prices the return on. */
  priced: Set<typeof schema.taxBrackets.$inferSelect>,
) {
  const status = parseReturnFilingStatus(filingStatus);
  if (!status) return null;
  const row = filingRules(status).survivorRow;
  const bracketRow = allBrackets.find(
    (b) => b.filingStatus === row && b.w4Checkbox === false,
  );
  if (!bracketRow) return null;
  priced.add(bracketRow);
  // People 65+ in the year, at most as many as the return has.
  const over65 = Math.min(
    results.filter((r) =>
      reachesAgeRule(
        calendarYear(r.person.dateOfBirth),
        "taxAge65",
        pricedYear,
      ),
    ).length,
    filingRules(status).peopleOnReturn,
  );
  return calculateHouseholdTax({
    people: results.flatMap((r) => (r.earnings ? [r.earnings] : [])),
    taxBrackets: liabilityBracketInput(bracketRow, limitsMap),
    medicareLiabilityThreshold:
      limitsRecord[medicareLiabilityKey(status)] ?? null,
    ageDeductions: {
      terms: returnDeductionTerms(limitsRecord, status),
      over65,
      year: pricedYear,
    },
  });
}
