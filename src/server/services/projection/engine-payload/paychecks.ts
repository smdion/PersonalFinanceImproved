/** Each earner's paycheck input as the Paycheck page builds it: what a gap year's take-home reads. */
import type { Db } from "@/lib/db";
import type { PaycheckInput } from "@/lib/pure/paycheck/paycheck.types";
import { createRequestScope } from "@/server/data/request-scope";
import {
  jobPaycheckSetup,
  loadPaycheckData,
} from "@/server/services/paycheck/paycheck-setup";

/**
 * The paycheck input of each projection job (one per person), under the same profile pair, with
 * no What-If. The bonus is the formula's, as the projection's pay is. A job whose Salary Profile
 * entry matches no withholding table is left out: the engine names it.
 */
export async function earnerPaychecks(
  db: Db,
  asOf: Date,
  profiles: { contributionProfileId?: number; salaryProfileId?: number },
  jobs: readonly { id: number; personId: number }[],
): Promise<Record<number, PaycheckInput>> {
  const data = await loadPaycheckData(
    { db, scope: createRequestScope(db, asOf, null) },
    {
      contributionProfileId: profiles.contributionProfileId,
      salaryProfileId: profiles.salaryProfileId,
    },
  );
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
  return byPerson;
}
