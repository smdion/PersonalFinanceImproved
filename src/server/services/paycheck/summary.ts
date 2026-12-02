/** The paycheck summary (paycheck.computeSummary), priced on a profile pair, tax year and What-If. */
import type { z } from "zod/v4";
import type { Db } from "@/lib/db";
import type { RequestScope } from "@/server/data/request-scope";
import { calendarDateOf } from "@/lib/utils/calendar-date";
import { DEFAULT_BONUS_DESTINATION } from "@/lib/config/enum-values";
import { roundToCents, sumBy } from "@/lib/utils/math";
import { bonusCheckContribution } from "@/lib/pure/paycheck/bonus";
import { calculatePaycheck } from "@/lib/pure/paycheck/per-check";
import {
  checksPaidYtd,
  countPeriodsElapsed,
} from "@/lib/pure/paycheck/pay-periods-in-year";
import { withheldThroughPeriod } from "@/lib/pure/paycheck/year-schedule";
import {
  getRegularPeriodsPerMonth,
  getBudgetFrequencyNote,
} from "@/lib/pure/paycheck/budget-periods";
import { jobScheduleDates } from "@/lib/pure/paycheck/paycheck-input";
import { salaryDivisor } from "@/lib/pure/paycheck/year-paydays";
import { jointRows } from "@/lib/pure/contributions/row-amounts";
import { getIncompleteContribAccountIds } from "@/lib/pure/contributions/profile-fields";
import { toNumber } from "@/lib/utils/numbers";
import {
  computeAnnualEarnings,
  sumHouseholdIncome,
} from "@/lib/pure/household/household-income";
import { findActiveJob, otherCurrentJobs } from "@/lib/pure/household/profiles";
import { householdTotals } from "@/server/services/paycheck/household-totals";
import { loadPaycheckData } from "@/server/services/paycheck/paycheck-setup";
import {
  buildPaycheckInputForJob,
  jobCheckBasis,
} from "@/lib/pure/paycheck/paycheck-input";
import { buildContribAccounts } from "@/lib/pure/contributions/paycheck-accounts";
import { getPeriodsPerYear } from "@/lib/config/pay-periods";
import {
  resolveCompensation,
  applyActiveSalary,
  applyActiveBonusTerms,
  contributionPay,
} from "@/lib/pure/household/compensation";
import type { DeductionLine } from "@/lib/pure/paycheck/paycheck.types";
import {
  deductionLine,
  earningLines,
} from "@/lib/pure/paycheck/paycheck-lines";
import { ficaCapContext } from "@/lib/pure/contributions/irs-limits";
import { buildBracketInput } from "@/lib/pure/paycheck/withholding";
import {
  checkPaychecks,
  yearEarnings,
} from "@/lib/pure/paycheck/person-paycheck";
import type { zPaycheckSummaryInput } from "@/server/services/paycheck/paycheck-setup";

export async function computePaycheckSummary(
  ctx: { db: Db; scope: RequestScope },
  input: z.output<typeof zPaycheckSummaryInput>,
) {
  const {
    deductionEditMap,
    people,
    allJobs,
    contributionAccounts,
    allEarnings,
    allContributions,
    resolvedTax,
    taxYear,
    allBrackets,
    rateNotesOf,
    priced,
    limitsRecord,
    limitsMap,
    effectiveSalaryMap,
    salaryProfileActiveMap,
    profileResult,
    accountActiveFields,
    effectiveJobs,
    asOfDate,
    capHousehold,
    effectiveContributions,
  } = await loadPaycheckData(ctx, input);

  /**
   * One job's paycheck inputs (W-4, Salary Profile salary/bonus, deductions, other pay,
   * contributions), current or ended this year. `sandbox`: apply the What-If (current job only).
   * Null when the job's Salary Profile entry is incomplete.
   */
  const jobPaycheckSetup = (
    job: (typeof effectiveJobs)[number],
    person: (typeof people)[number],
    opts: { sandbox: boolean; asOf?: Date },
  ) => {
    // job.w4FilingStatus is undefined when this job has no entry in
    // the active Salary Profile (an entry is always complete — see
    // mergeSalaryProfileJobFields): no bracket row = incomplete.
    const bracketRow = allBrackets.find(
      (b) =>
        b.filingStatus === job.w4FilingStatus &&
        b.w4Checkbox === job.w4Box2cChecked,
    );
    if (!bracketRow) return null;
    priced.add(bracketRow);
    // A job has no salary/bonus of its own — the Salary Profile, then
    // (current job only) the What-If sandbox.
    const comp = resolveCompensation(salaryProfileActiveMap, job.id);
    const salary = opts.sandbox
      ? applyActiveSalary(person.id, comp.salary, effectiveSalaryMap)
      : comp.salary;
    const periodsPerYear = getPeriodsPerYear(job.payPeriod!);
    const taxBracketInput = buildBracketInput(
      bracketRow,
      limitsMap,
      allBrackets,
    );
    // Profile-resolved deductions, then (current job) the What-If's
    // edits — the same arithmetic every deduction goes through.
    const jobDeductions = profileResult.deductions.filter(
      (d) => d.jobId === job.id,
    );
    const deductions: DeductionLine[] = jobDeductions.map((d) =>
      deductionLine(
        d,
        (opts.sandbox ? deductionEditMap.get(d.id) : undefined) ??
          toNumber(String(d.amountPerPeriod)),
      ),
    );
    // Other pay: rows for this job, amounts from its Salary Profile entry.
    const earningLinesForJob = earningLines(
      allEarnings.filter((e) => e.jobId === job.id),
      salaryProfileActiveMap.get(job.id)?.otherEarnings,
    );
    if (opts.sandbox)
      for (const addition of input?.sandboxDeductionAdditions ?? []) {
        if (addition.personId !== person.id) continue;
        deductions.push(
          deductionLine(
            {
              deductionName: addition.name,
              isPretax: addition.isPretax,
              ficaExempt: addition.ficaExempt,
            },
            addition.amountPerPeriod,
          ),
        );
      }
    // The current job: its active contributions plus the person's own. An ended
    // job: every contribution it carried (it can't tell when one was switched
    // off), never the person's own.
    const jobContribs = effectiveContributions.filter(
      (c) => c.jobId === job.id && (opts.sandbox ? c.isActive : true),
    );
    const personalContribs = opts.sandbox
      ? effectiveContributions.filter(
          (c) =>
            c.jobId === null &&
            c.personId === person.id &&
            c.isActive &&
            c.ownership !== "joint",
        )
      : [];
    const bonusTerms = opts.sandbox
      ? applyActiveBonusTerms(effectiveSalaryMap.get(person.id), comp.terms)
      : comp.terms;
    const contribAccounts = buildContribAccounts(
      jobContribs,
      personalContribs,
      salary,
      jobCheckBasis(job, opts.asOf ?? asOfDate),
      ficaCapContext(limitsRecord, person.dateOfBirth, taxYear),
      contributionPay(salary, bonusTerms, comp.bonusOverride).bonusGross,
    );
    // This year's actual paid-out bonus, if pinned on the Salary
    // Profile entry (SalaryEntry.bonusOverride).
    const paycheckInput = buildPaycheckInputForJob(job, {
      salary,
      bonusTerms,
      bonusOverride: comp.bonusOverride,
      contributionAccounts: contribAccounts,
      deductions,
      earnings: earningLinesForJob,
      taxBrackets: taxBracketInput,
      limitsMap,
      limitsRecord,
      asOfDate: opts.asOf ?? asOfDate,
    });
    return {
      comp,
      salary,
      periodsPerYear,
      taxBracketInput,
      jobDeductions,
      deductions,
      earningLinesForJob,
      jobContribs,
      personalContribs,
      bonusTerms,
      contribAccounts,
      paycheckInput,
    };
  };

  /**
   * A person's jobs that ended this tax year (with or without a job now), each paid to its end
   * from its own Salary Profile entry, no What-If. `endedWithheld`: their federal + FICA withheld.
   * `currentJobId` is excluded: the current job is counted as current, up to its last day.
   */
  const endedJobYears = (
    person: (typeof people)[number],
    currentJobId?: number,
  ) => {
    const endedJobs = effectiveJobs.filter(
      (j) =>
        j.personId === person.id &&
        j.id !== currentJobId &&
        !j.isSpeculative &&
        j.endDate != null &&
        Number(String(j.endDate).slice(0, 4)) === taxYear,
    );
    const endedYears = endedJobs.flatMap((job) => {
      const end = new Date(`${String(job.endDate).slice(0, 10)}T12:00:00Z`);
      const ended = jobPaycheckSetup(job, person, {
        sandbox: false,
        asOf: end,
      });
      if (!ended) return [];
      const endedPaycheck = calculatePaycheck(ended.paycheckInput);
      const anchor = jobScheduleDates(job).anchorPayDate;
      // Its paydays from the year's start (or its own) to its end.
      const checks = checksPaidYtd(
        end,
        job.payPeriod!,
        anchor,
        ended.periodsPerYear,
        job.startDate,
      );
      const paydaysToEnd = countPeriodsElapsed(end, job.payPeriod!, anchor);
      return [
        {
          employerName: job.employerName,
          bonusUndated: endedPaycheck.bonusUndated,
          // Withheld so far: its checks to today, or to its end when
          // that's passed (the earnings count to the end either way).
          withheld: withheldThroughPeriod(
            endedPaycheck.yearSchedule,
            Math.min(
              countPeriodsElapsed(
                end < asOfDate ? end : asOfDate,
                job.payPeriod!,
                anchor,
              ),
              endedPaycheck.periodsPerYear,
            ),
          ),
          year: computeAnnualEarnings({
            salary: ended.salary,
            salaryDivisor: salaryDivisor(ended.paycheckInput),
            paycheck: endedPaycheck,
            contributionAccounts: ended.contribAccounts,
            deductions: ended.deductions,
            checks,
            // Only a bonus dated on or before its last day.
            bonusPaid:
              endedPaycheck.bonusPeriod !== null &&
              endedPaycheck.bonusPeriod <= paydaysToEnd,
          }),
        },
      ];
    });
    return {
      endedJobs,
      endedYears: endedYears.map((e) => e.year),
      undatedBonusEmployers: endedYears
        .filter((e) => e.bonusUndated)
        .map((e) => e.employerName),
      endedWithheld: {
        federal: roundToCents(sumBy(endedYears, (e) => e.withheld.federal)),
        fica: roundToCents(sumBy(endedYears, (e) => e.withheld.fica)),
      },
    };
  };

  const results = await Promise.all(
    people.map(async (person) => {
      // Personal (jobless) contributions show with or without a job: before the early returns.
      const incompleteAccountIds = getIncompleteContribAccountIds(
        allContributions.filter(
          (c) =>
            c.personId === person.id &&
            (c.jobId === null || allJobs.some((j) => j.id === c.jobId)),
        ),
        accountActiveFields,
      );

      // No current job (or an incomplete one): the year's pay is
      // what jobs that ended this year paid — null when none did.
      const endedOnly = () => {
        const { endedYears, endedWithheld, undatedBonusEmployers } =
          endedJobYears(person);
        return {
          earnings:
            endedYears.length > 0 ? sumHouseholdIncome(endedYears) : null,
          endedWithheld,
          bonusNotCounted: undatedBonusEmployers,
        };
      };
      const activeJob = findActiveJob(effectiveJobs, person.id, asOfDate);
      if (!activeJob) {
        // A job that hasn't started: no paycheck yet, and its pay isn't
        // counted until it starts.
        const upcoming = effectiveJobs
          .filter(
            (j) =>
              j.personId === person.id &&
              !j.isSpeculative &&
              String(j.startDate).slice(0, 10) > calendarDateOf(asOfDate),
          )
          .sort((a, b) =>
            String(a.startDate).localeCompare(String(b.startDate)),
          )[0];
        return {
          person,
          job: null,
          salary: 0,
          paycheck: null,
          upcomingJob: upcoming
            ? {
                employerName: upcoming.employerName,
                startDate: String(upcoming.startDate).slice(0, 10),
              }
            : null,
          ...endedOnly(),
          rawDeductions: [],
          rawContribs: [],
          incompleteAccountIds,
        };
      }
      const jobForClient = activeJob;

      const setup = jobPaycheckSetup(activeJob, person, {
        sandbox: true,
      });
      if (!setup) {
        return {
          person,
          job: jobForClient,
          salary: 0,
          paycheck: null,
          ...endedOnly(),
          rawDeductions: [],
          rawContribs: [],
          incompleteAccountIds,
        };
      }
      const {
        comp,
        salary,
        periodsPerYear,
        taxBracketInput,
        jobDeductions,
        deductions,
        jobContribs,
        personalContribs,
        bonusTerms,
        contribAccounts,
        paycheckInput,
      } = setup;
      const { paycheck, paystubPaycheck, fullFormulaBonusEstimate } =
        checkPaychecks(
          paycheckInput,
          jobContribs,
          personalContribs,
          salary,
          limitsRecord,
          person,
          taxYear,
          bonusTerms,
          comp,
        );
      const {
        blendedAnnual,
        earnings,
        endedWithheld,
        bonusNotCounted,
        yearPayNote,
      } = yearEarnings(
        activeJob,
        paycheck,
        salaryDivisor(paycheckInput),
        salary,
        contribAccounts,
        deductions,
        endedJobYears,
        person,
      );

      const rawContribs = [...jobContribs, ...personalContribs];
      const budgetOverride = activeJob.budgetPeriodsPerMonth ?? null;

      return {
        person,
        job: jobForClient,
        salary,
        /** Set when this person's year starts with the current job: pay before
         *  `startDate` isn't counted (no earlier job, or missingEndedJob). */
        yearPayNote,
        /** Employers of jobs ending this tax year whose bonus has no
         *  date — left out of this year's income (it may be paid
         *  after the last day). */
        bonusNotCounted,
        /** Bonus terms in effect (the active Salary Profile's, with the What-If's
         *  edits on top), as numbers, for clients that pre-fill from the resolved
         *  value rather than `job`'s profile-unaware fields. */
        resolvedBonusTerms: {
          bonusPercent: toNumber(bonusTerms.bonusPercent),
          bonusMultiplier:
            bonusTerms.bonusMultiplier === null
              ? 1
              : toNumber(bonusTerms.bonusMultiplier),
          monthsInBonusYear: bonusTerms.monthsInBonusYear ?? 12,
          bonusOverride: comp.bonusOverride,
        },
        paycheck,
        /** The paycheck on the configured contributions, for the
         *  pay-stub check — null when nothing is capped (same as
         *  `paycheck`). */
        paystubPaycheck,
        fullFormulaBonusEstimate,
        blendedAnnual,
        earnings,
        /** What jobs that ended this year withheld (federal + FICA) —
         *  added to the current job's withholding so far. */
        endedWithheld,
        rawDeductions: jobDeductions,
        /** This job's other-pay lines with their per-check amount from
         *  the Salary Profile entry (0 when it sets none). */
        earningRows: allEarnings
          .filter((e) => e.jobId === activeJob.id)
          .map((e) => ({
            ...e,
            amount:
              salaryProfileActiveMap.get(activeJob.id)?.otherEarnings?.[
                String(e.id)
              ] ?? 0,
          })),
        rawContribs,
        otherCurrentJobs: otherCurrentJobs(effectiveJobs, activeJob, asOfDate),
        /** The year's Social Security / Medicare rates, wage base and Additional
         *  Medicare threshold, from tax data: what "Check against your pay stub"
         *  works back from. */
        ficaRates: {
          socialSecurity: taxBracketInput.socialSecurityRate,
          medicare: taxBracketInput.medicareRate,
          socialSecurityWageBase: taxBracketInput.socialSecurityWageBase,
          medicareWithholdingThreshold:
            taxBracketInput.medicareAdditionalThreshold,
          additionalMedicare: taxBracketInput.medicareAdditionalRate,
        },
        /** Where this job's bonus goes (its Salary Profile entry;
         *  absent = the budget). */
        bonusDestination:
          salaryProfileActiveMap.get(activeJob.id)?.bonusDestination ??
          DEFAULT_BONUS_DESTINATION,
        /** The accounts the bonus check takes, and how much — the
         *  accounts set to be taken from bonus checks (fromBonus). */
        bonusCheckAccounts: contribAccounts.flatMap((a) => {
          const amount = bonusCheckContribution(
            a,
            paycheck.bonusEstimate.bonusGross,
          );
          return a.id !== undefined && amount > 0 ? [{ id: a.id, amount }] : [];
        }),
        budgetPerMonth: getRegularPeriodsPerMonth(
          periodsPerYear,
          budgetOverride,
        ),
        budgetNote: getBudgetFrequencyNote(
          activeJob.payPeriod!,
          budgetOverride,
        ),
        incompleteAccountIds,
      };
    }),
  );

  const jointContribs = jointRows(
    effectiveContributions,
    effectiveJobs,
    asOfDate,
  );
  const {
    householdIncome,
    householdFilingStatus,
    householdTax,
    rothIra,
    hsaBuffers,
  } = householdTotals(
    results,
    capHousehold,
    allBrackets,
    limitsMap,
    limitsRecord,
    taxYear,
    priced,
  );

  return {
    people: results,
    jointContribs,
    householdIncome,
    householdTax,
    /** The tax-return filing status the household tax was figured for
     *  (null: none set and no W-4 to stand in). */
    filingStatus: householdFilingStatus,
    /** Where it came from: the household setting, the active
     *  Retirement Profile, or a W-4 standing in. */
    filingStatusSource: householdFilingStatus
      ? capHousehold.filingStatusSource
      : null,
    rothIra,
    hsaBuffers,
    unknownTypeNotes: [...contributionAccounts.notes, ...rateNotesOf(priced)],
    // The tax-data vintage this summary was priced under — for a
    // "Tax data: YYYY" indicator, matching the retirement projection side.
    taxYear,
    taxParamsVersion: resolvedTax?.version ?? 0,
  };
}
