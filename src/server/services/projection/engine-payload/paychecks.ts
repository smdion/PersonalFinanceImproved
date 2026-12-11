/** Each earner's paycheck input as the Paycheck page builds it: what a gap year's take-home reads. */
import type { Db } from "@/lib/db";
import type {
  EarnerPaychecks,
  PaycheckInput,
} from "@/lib/pure/paycheck/paycheck.types";
import { createRequestScope } from "@/server/data/request-scope";
import {
  jobPaycheckSetup,
  loadPaycheckData,
  type PaycheckData,
} from "@/server/services/paycheck/paycheck-setup";

/** The Paycheck page's data on the payload's profiles: no What-If, the as-of year's tables. */
export function payloadPaycheckData(
  db: Db,
  asOf: Date,
  profiles: { contributionProfileId?: number; salaryProfileId?: number },
) {
  return loadPaycheckData(
    { db, scope: createRequestScope(db, asOf, null) },
    {
      contributionProfileId: profiles.contributionProfileId,
      salaryProfileId: profiles.salaryProfileId,
    },
  );
}

/** Each projection job's paycheck input (a person's one followed job, `projectionJobs`; same
 *  profiles, no What-If, the formula bonus), its limits' year and its withholding tables' year,
 *  which later years grow each from. A job matching no withholding table is left out: the engine names it. */
export function earnerPaychecks(
  data: PaycheckData,
  jobs: readonly { id: number; personId: number }[],
): EarnerPaychecks {
  const byPerson: Record<number, PaycheckInput> = {};
  for (const projected of jobs) {
    const job = data.effectiveJobs.find((j) => j.id === projected.id);
    const person = data.people.find((p) => p.id === projected.personId);
    if (!job || !person) continue;
    // The current job with no What-If input: the Paycheck page's own setup.
    const setup = jobPaycheckSetup(data, job, person, { sandbox: true });
    if (setup)
      byPerson[person.id] = { ...setup.paycheckInput, bonusOverride: null };
  }
  return {
    taxYear: data.taxYear,
    withholdingYear: data.resolvedTax?.sectionYears.withholding ?? undefined,
    byPerson,
  };
}
