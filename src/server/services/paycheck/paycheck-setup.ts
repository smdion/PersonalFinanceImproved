/** The Paycheck page's paycheck inputs: the household's data under a profile pair, tax year and
 *  What-If, loaded and capped, and each job's input built from it. */
import { z } from "zod/v4";
import { summaryProfileIdFields } from "@/lib/pure/household/profile-selection.schema";
import {
  zSandboxSalaryEntries,
  zSandboxDeductionEdits,
  zSandboxDeductionAdditions,
  zSandboxContribActiveFields,
  zSandboxContribAdditions,
} from "@/lib/pure/household/what-if.schema";
import type { Db } from "@/lib/db";
import type { RequestScope } from "@/server/data/request-scope";
import { loadCapHousehold } from "@/server/services/contributions/caps";
import { capForRequest } from "@/lib/pure/contributions/cap-request";
import {
  incompleteRowNotes,
  loadPageContributionAccounts,
} from "@/server/services/contributions/unknown-type-notes";
import * as schema from "@/lib/db/schema";
import { loadEffectiveSalaryProfile } from "@/server/services/profiles/salary-profile";
import {
  applyContribActiveFields,
  buildSandboxContribRow,
  loadAndApplyContribProfile,
} from "@/server/services/contributions/profile";
import { getAllPeople } from "@/server/data/people";
import {
  applySandboxSalaryEntries,
  resolveCompensation,
  applyActiveSalary,
  applyActiveBonusTerms,
  contributionPay,
} from "@/lib/pure/household/compensation";
import {
  buildPaycheckInputForJob,
  jobCheckBasis,
} from "@/lib/pure/paycheck/paycheck-input";
import { buildContribAccounts } from "@/lib/pure/contributions/paycheck-accounts";
import { toNumber } from "@/lib/utils/numbers";
import { getPeriodsPerYear } from "@/lib/config/pay-periods";
import type { DeductionLine } from "@/lib/pure/paycheck/paycheck.types";
import {
  deductionLine,
  jobEarningLines,
} from "@/lib/pure/paycheck/paycheck-lines";
import { ficaCapContext } from "@/lib/pure/contributions/irs-limits";
import { buildBracketInput } from "@/lib/pure/paycheck/withholding";
import {
  candidateYears,
  readWithholdingTables,
  resolvePaycheckTaxParams,
} from "@/lib/pure/tax/resolve-tax-params";

export const zPaycheckSummaryInput = z
  .object({
    taxYearOverride: z.number().int().min(2000).max(2100).optional(),
    ...summaryProfileIdFields,
    /** The What-If tab's hand-edited salary/bonus entries — highest
     *  precedence tier, above the Salary Profile. See applySandboxSalaryEntries. */
    sandboxSalaryEntries: zSandboxSalaryEntries,
    /** The What-If tab's hand-edited amount for an existing deduction. */
    sandboxDeductionEdits: zSandboxDeductionEdits,
    /** The What-If tab's hand-added hypothetical deductions. */
    sandboxDeductionAdditions: zSandboxDeductionAdditions,
    /** The What-If tab's hand-edited contribution account values —
     *  one more layer on top of the picked Contribution Profile's own
     *  overrides, via the SAME applyContribActiveFields merge. */
    sandboxContribActiveFields: zSandboxContribActiveFields,
    /** The What-If tab's hand-added hypothetical contribution
     *  accounts — no DB row, personId-keyed. */
    sandboxContribAdditions: zSandboxContribAdditions,
  })
  .optional();

/** The note for a paycheck year priced on an earlier year's withholding tables. */
function withholdingStandInNote(taxYear: number, withholdingYear: number) {
  return `${taxYear}'s withholding tables (Tax Brackets) are not all stored yet, so withholding reads ${withholdingYear}'s. Add them in Settings → Reference Data.`;
}

/** The household's people, jobs, capped contributions and withholding tables under a profile
 *  pair, tax year and What-If: what each job's paycheck input is built from. */
export async function loadPaycheckData(
  ctx: { db: Db; scope: RequestScope },
  input: z.output<typeof zPaycheckSummaryInput>,
) {
  const deductionEditMap = new Map(
    (input?.sandboxDeductionEdits ?? []).map((e) => [e.id, e.amountPerPeriod]),
  );
  const [
    people,
    allJobs,
    allDeductions,
    contributionAccounts,
    allLimitRows,
    allBracketRows,
    allTaxParams,
    allEarnings,
  ] = await Promise.all([
    ctx.scope.load(getAllPeople),
    ctx.db.select().from(schema.jobs),
    ctx.db.select().from(schema.paycheckDeductions),
    loadPageContributionAccounts(ctx.db),
    ctx.db.select().from(schema.contributionLimits),
    ctx.db.select().from(schema.taxBrackets),
    ctx.db.select().from(schema.taxParams),
    ctx.db.select().from(schema.paycheckEarnings),
  ]);
  const allContributions = contributionAccounts.known;

  // Same resolver as the retirement engine: a picked year, never another
  // year's limits; with none picked, the as-of year's. A year with no
  // withholding tables yet reads the newest earlier year's, named in a note.
  const taxRows = {
    vintage: allTaxParams,
    contributionLimits: allLimitRows,
    withholdingBrackets: allBracketRows,
    ltcgBrackets: [],
    irmaaBrackets: [],
    fpl: [],
  };
  const asOfYear = ctx.scope.asOf.getFullYear();
  const pickedYear = input?.taxYearOverride;
  // The tables' year: a picked year (empty with none stored), else as of or a stand-in. The
  // year being priced, which ages and the law's dates read, is never a stand-in.
  const defaultTax = resolvePaycheckTaxParams(taxRows, asOfYear);
  const resolvedTax =
    pickedYear == null
      ? defaultTax
      : resolvePaycheckTaxParams(taxRows, asOfYear, pickedYear);
  const defaultTaxYear = defaultTax.resolvedYear;
  const taxYear = pickedYear ?? defaultTaxYear;
  const pricedYear = pickedYear ?? asOfYear;
  const withholdingYear = resolvedTax?.sectionYears.withholding;
  const { tables: allBrackets, rateNotesOf } = readWithholdingTables(
    allBracketRows.filter((b) => b.taxYear === withholdingYear),
  );
  // The notes for the tables a paycheck read: an earlier year's, a negative rate.
  const tableNotesOf = (used: ReadonlySet<(typeof allBrackets)[number]>) => [
    ...(withholdingYear != null && withholdingYear !== taxYear
      ? [withholdingStandInNote(taxYear, withholdingYear)]
      : []),
    ...rateNotesOf(used),
  ];
  const priced = new Set<(typeof allBrackets)[number]>(); // the tables read

  const limitsRecord: Record<string, number> = resolvedTax?.limits ?? {};
  const limitsMap = new Map<string, number>(Object.entries(limitsRecord));

  // Salaries: the What-If sandbox first, then the Salary Profile (no salaryProfileId = the
  // active one). The Contribution Profile sets no salary, only account/job fields.
  const effectiveSalaryMap = applySandboxSalaryEntries(
    input?.sandboxSalaryEntries,
    new Map(),
  );
  const salaryProfileActiveMap = await loadEffectiveSalaryProfile(
    ctx.db,
    input?.salaryProfileId,
  );
  const profileResult = await loadAndApplyContribProfile(
    ctx.db,
    input?.contributionProfileId,
    allContributions,
    allJobs,
    salaryProfileActiveMap,
    allDeductions,
  );
  // Accounts with no active value under this profile (applyContribActiveFields excludes
  // them) are surfaced per person, so a card never shows a quietly shrunk total.
  const accountActiveFields = profileResult.contribActiveFields;
  // The What-If tab's sandbox edits apply last, through the same merge
  // function: one more layer, never a second resolution path.
  const sandboxed = applyContribActiveFields(
    profileResult.contribs,
    input?.sandboxContribActiveFields ?? {},
    true,
  );
  // What-If additions: this request only, never written; a negative id is never a stored row's.
  for (const [i, addition] of (
    input?.sandboxContribAdditions ?? []
  ).entries()) {
    sandboxed.push(buildSandboxContribRow(addition, -(i + 1)));
  }
  const effectiveJobs = profileResult.jobs;
  const asOfDate = ctx.scope.asOf;
  contributionAccounts.notes.push(
    ...(await incompleteRowNotes(ctx.db, sandboxed, effectiveJobs, asOfDate)),
  );
  // The IRS-limit cap pass: every figure below reads the capped value. A
  // picked year caps at its stored limits; none picked, at this year's.
  const capHousehold = await loadCapHousehold(
    ctx.db,
    people,
    pickedYear == null ? null : limitsRecord,
    asOfDate,
    pricedYear,
    salaryProfileActiveMap,
  );
  const effectiveContributions = capForRequest(
    sandboxed,
    capHousehold,
    effectiveJobs,
    salaryProfileActiveMap,
    effectiveSalaryMap,
  );
  return {
    input,
    deductionEditMap,
    people,
    allJobs,
    contributionAccounts,
    allEarnings,
    allContributions,
    resolvedTax,
    taxYear,
    pricedYear,
    yearChips: { taxYears: candidateYears(taxRows).reverse(), defaultTaxYear },
    allBrackets,
    tableNotesOf,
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
  };
}

export type PaycheckData = Awaited<ReturnType<typeof loadPaycheckData>>;

/**
 * One job's paycheck inputs (W-4, Salary Profile salary/bonus, deductions, other pay,
 * contributions), current or ended this year. `sandbox`: apply the What-If (current job only).
 * Null when the job's Salary Profile entry is incomplete.
 */
export function jobPaycheckSetup(
  data: PaycheckData,
  job: PaycheckData["effectiveJobs"][number],
  person: PaycheckData["people"][number],
  opts: { sandbox: boolean; asOf?: Date },
) {
  const { input, allBrackets, salaryProfileActiveMap, limitsMap } = data;
  const { effectiveSalaryMap, limitsRecord, pricedYear, asOfDate } = data;
  const { resolvedTax } = data;
  // job.w4FilingStatus is undefined when this job has no entry in
  // the active Salary Profile (an entry is always complete — see
  // mergeSalaryProfileJobFields): no bracket row = incomplete.
  const bracketRow = allBrackets.find(
    (b) =>
      b.filingStatus === job.w4FilingStatus &&
      b.w4Checkbox === job.w4Box2cChecked,
  );
  if (!bracketRow || !resolvedTax) return null;
  data.priced.add(bracketRow);
  // A job has no salary/bonus of its own — the Salary Profile, then
  // (current job only) the What-If sandbox.
  const comp = resolveCompensation(
    salaryProfileActiveMap,
    job.id,
    (opts.asOf ?? asOfDate).getFullYear(),
  );
  const salary = opts.sandbox
    ? applyActiveSalary(person.id, comp.salary, effectiveSalaryMap)
    : comp.salary;
  const periodsPerYear = getPeriodsPerYear(job.payPeriod!);
  const taxBracketInput = buildBracketInput(bracketRow, limitsMap, {
    brackets: allBrackets,
    limits: resolvedTax.withholdingLimits,
  });
  // Profile-resolved deductions, then (current job) the What-If's
  // edits — the same arithmetic every deduction goes through.
  const jobDeductions = data.profileResult.deductions.filter(
    (d) => d.jobId === job.id,
  );
  const deductions: DeductionLine[] = jobDeductions.map((d) =>
    deductionLine(
      d,
      (opts.sandbox ? data.deductionEditMap.get(d.id) : undefined) ??
        toNumber(String(d.amountPerPeriod)),
    ),
  );
  const earningLinesForJob = jobEarningLines(
    data.allEarnings,
    job.id,
    salaryProfileActiveMap.get(job.id),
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
  const jobContributions = data.effectiveContributions.filter(
    (c) => c.jobId === job.id && (opts.sandbox ? c.isActive : true),
  );
  const personalContributions = opts.sandbox
    ? data.effectiveContributions.filter(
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
  const contributionInputs = buildContribAccounts(
    jobContributions,
    personalContributions,
    salary,
    jobCheckBasis(job, opts.asOf ?? asOfDate),
    ficaCapContext(limitsRecord, person.dateOfBirth, pricedYear),
    contributionPay(salary, bonusTerms, comp.bonusOverride).bonusGross,
  );
  // This year's actual paid-out bonus, if pinned on the Salary
  // Profile entry (SalaryEntry.bonusOverride).
  const paycheckInput = buildPaycheckInputForJob(job, {
    salary,
    bonusTerms,
    bonusOverride: comp.bonusOverride,
    contributionAccounts: contributionInputs,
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
    jobContributions,
    personalContributions,
    bonusTerms,
    contributionInputs,
    paycheckInput,
  };
}
