/**
 * What the active paycheck setup sends to each tracked account in a year, by payer and tax
 * treatment, to split a feed's single deposit (lib/pure/investments/flow-suggestions.ts).
 */
import { loadCapHousehold } from "@/server/services/contributions/caps";
import { capForRequest } from "@/lib/pure/contributions/cap-request";
import { getAllPeople } from "@/server/data/people";
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { isPreTaxTreatment, isTaxFree } from "@/lib/config/account-types";
import type {
  AccountContributionMix,
  ContributionMix,
} from "@/lib/pure/investments/flow-suggestions";
import { filterActiveJobs } from "@/lib/pure/household/profiles";
import { toNumber } from "@/lib/utils/numbers";
import { payCalendarDay } from "@/lib/utils/date";
import {
  contribRemainingFraction,
  contribStepFraction,
  monthsDoneYtd,
} from "@/lib/pure/paycheck/pay-periods-in-year";
import { rowChecksLeft } from "@/lib/pure/paycheck/job-last-check";
import { DEFAULT_PAY_PERIODS_PER_YEAR } from "@/lib/constants";
import {
  contributionPay,
  resolveCompensation,
} from "@/lib/pure/household/compensation";
import { loadEffectiveSalaryProfile } from "@/server/services/profiles/salary-profile";
import {
  computeGroupedEmployerMatch,
  matchGroupKey,
  matchPayGroupsWithBonus,
  storedMatchRate,
} from "@/lib/pure/contributions/employer-match";
import {
  loadAndApplyContribProfile,
  type applyContribProfileRow,
} from "@/server/services/contributions/profile";
import { annualContributionWithBonus } from "@/lib/pure/contributions/contribution-rows";
import { rowPaySchedule } from "@/lib/pure/contributions/row-pay";
import { jobBonusPayday } from "@/lib/pure/paycheck/bonus-check";
import type { Db } from "@/lib/db";

type MixRow = ReturnType<typeof applyContribProfileRow>["contribs"][number];

/** Each tracked row's employer match on its match pay, grouped as the plan matches. */
function mixMatch(
  resolved: readonly { c: MixRow; matchPay: number; annual: number }[],
  limits: Readonly<Record<string, number>>,
) {
  return computeGroupedEmployerMatch(
    resolved.map(({ c, matchPay, annual }) => ({
      id: c.id,
      jobId: c.jobId,
      personId: c.personId,
      performanceAccountId: c.performanceAccountId,
      accountType: c.accountType,
      parentCategory: c.parentCategory,
      annual,
      contributionMethod: c.contributionMethod,
      salary: matchPay,
      employerMatchType: c.employerMatchType,
      employerMatchValue: toNumber(c.employerMatchValue),
      employerMatchRate: storedMatchRate(c.employerMatchRate),
      employerMaxMatchPct: toNumber(c.employerMaxMatchPct),
      employerMatchTaxTreatment: c.employerMatchTaxTreatment,
    })),
    limits,
  );
}

export async function loadContributionMix(
  db: Db,
  when: Date,
  /** Tracked account → the day its latest contribution actually arrived (live data). */
  contributedThrough?: ReadonlyMap<number, string>,
): Promise<Map<number, AccountContributionMix>> {
  // `when`'s local day on the pay calendar: the local and UTC readers below both read it.
  const asOf = payCalendarDay(when);
  const [allJobs, contribs] = await Promise.all([
    db.select().from(schema.jobs),
    db
      .select()
      .from(schema.contributionAccounts)
      .where(eq(schema.contributionAccounts.isActive, true)),
  ]);
  if (!contribs.some((c) => c.performanceAccountId != null)) return new Map();

  const active = await loadEffectiveSalaryProfile(db, null);
  const { contribs: effective, jobs } = await loadAndApplyContribProfile(
    db,
    null,
    contribs,
    filterActiveJobs(allJobs, asOf),
    active,
  );
  // Capped over a person's rows (a limit spans accounts), then the tracked.
  const people = await getAllPeople(db);
  const capHousehold = await loadCapHousehold(db, people, null, asOf);
  const rows = capForRequest(
    effective,
    capHousehold,
    jobs,
    active,
    new Map(),
  ).filter((c) => c.performanceAccountId != null);
  // The employer matches what's deferred, on the pay it came from — the
  // bonus counts for accounts taken from bonus checks (one rule).
  const bonusGroups = matchPayGroupsWithBonus(rows);

  const resolved = rows.map((c) => {
    const { periodsPerYear, job } = rowPaySchedule(c, jobs);
    const year = asOf.getFullYear(); // this year's pay, its set bonus included
    const comp =
      c.jobId != null && job ? resolveCompensation(active, job.id, year) : null;
    const pay = comp
      ? contributionPay(comp.salary, comp.terms, comp.bonusOverride)
      : { salary: 0, bonusGross: 0 };
    const salary = pay.salary;
    // The year's amount, bonus check included (annualContributionWithBonus),
    // and the share of it the regular paychecks carry.
    const annual = annualContributionWithBonus(c, pay, periodsPerYear);
    const regular = annualContributionWithBonus(c, { salary }, periodsPerYear);
    const regularShare = annual > 0 ? regular / annual : 1;
    const matchPay =
      salary + (bonusGroups.has(matchGroupKey(c)) ? pay.bonusGross : 0);
    // Where the year stands on this contribution's schedule — the same
    // paycheck walk the Contributions page's YTD / Year-End Estimate use.
    const payPeriods = periodsPerYear || DEFAULT_PAY_PERIODS_PER_YEAR;
    const elapsed = {
      checksLeft: rowChecksLeft(job, asOf, payPeriods),
      monthsElapsed: monthsDoneYtd(
        asOf,
        contributedThrough?.get(c.performanceAccountId!),
      ),
    };
    // The bonus check's part is still to come until its payday (unknown date:
    // like the paychecks).
    const bonusDate = job ? jobBonusPayday(job, asOf) : null;
    return {
      c,
      job,
      matchPay,
      annual,
      regularShare,
      bonusLeft: bonusDate === null ? null : bonusDate > asOf ? 1 : 0,
      remaining: contribRemainingFraction(c.contributionMethod, elapsed),
      step: contribStepFraction(c.contributionMethod, payPeriods),
    };
  });

  const match = mixMatch(resolved, capHousehold.limits);

  const empty = (): ContributionMix => ({
    employeePreTax: 0,
    employeeRoth: 0,
    employeeOther: 0,
    employer: 0,
    employerRoth: 0,
  });
  const add = (
    mix: ContributionMix,
    c: (typeof resolved)[number]["c"],
    annual: number,
  ) => {
    if (isTaxFree(c.taxTreatment)) mix.employeeRoth += annual;
    else if (isPreTaxTreatment(c.taxTreatment)) mix.employeePreTax += annual;
    else mix.employeeOther += annual;
    const m = match.get(c.id);
    mix.employer += m?.matchAnnual ?? 0;
    if (m && isTaxFree(m.employerMatchTaxTreatment))
      mix.employerRoth += m.matchAnnual;
  };
  const out = new Map<number, AccountContributionMix>();
  for (const {
    c,
    job,
    annual,
    regularShare,
    bonusLeft,
    remaining,
    step,
  } of resolved) {
    const account = out.get(c.performanceAccountId!) ?? {
      ...empty(),
      byPerson: new Map(),
      remainingThisYear: 0,
      perContribution: 0,
    };
    add(account, c, annual);
    const withMatch = annual + (match.get(c.id)?.matchAnnual ?? 0);
    // A paycheck's worth is the regular paychecks' part; the bonus check's
    // part is still to come only until its date.
    account.remainingThisYear +=
      withMatch *
      (regularShare * remaining +
        (1 - regularShare) * (bonusLeft ?? remaining));
    account.perContribution += withMatch * regularShare * step;
    // Whose paycheck it is: the contribution's person, else its job's.
    const person = c.personId ?? job?.personId ?? null;
    if (person !== null) {
      const own = account.byPerson.get(person) ?? empty();
      add(own, c, annual);
      account.byPerson.set(person, own);
    }
    out.set(c.performanceAccountId!, account);
  }
  return out;
}
