/**
 * Maps already-resolved values (salary, bonus terms, contributions, deductions, brackets, limits)
 * onto PaycheckInput. Callers resolve through their own pipelines (computePaycheckSummary with
 * What-If edits; computeJobNetPayPerCheck) and share only this construction tail.
 */
import type { PaycheckInput } from "@/lib/pure/paycheck/paycheck.types";
import type {
  BonusTerms,
  DeductionLine,
  EarningLine,
  TaxBracketInput,
  ContributionAccountInput,
} from "@/lib/pure/paycheck/paycheck.types";
import { toNumber } from "@/lib/utils/numbers";
import { payCalendarDayOf } from "@/lib/utils/date";
import { requireLimit } from "@/lib/pure/tax/tax-limits";
import { checkBasis } from "@/lib/pure/paycheck/year-paydays";

/**
 * Fields from the resolved Salary Profile entry (`startDate` from the job). Callers pass only a
 * complete entry, so `undefined` means a broken upstream contract; `null` is a real value
 * (`anchorPayDate: null` = no anchor, use start date).
 */
export interface JobForPaycheckInput {
  payPeriod: PaycheckInput["payPeriod"] | undefined;
  /** Optional in the entry: absent is the pay schedule's usual periods. */
  salaryDivisor?: PaycheckInput["salaryDivisor"];
  payWeek: PaycheckInput["payWeek"] | undefined;
  anchorPayDate: string | Date | null | undefined;
  startDate: string | Date;
  endDate: string | null | undefined;
  bonusMonth: number | null | undefined;
  bonusDayOfMonth: number | null | undefined;
  additionalFedWithholding: string | number | null | undefined;
}

export interface ResolvedPaycheckInputs {
  salary: number;
  bonusTerms: BonusTerms;
  /** This year's pinned actual bonus, if any — null means "use the formula." */
  bonusOverride: number | null;
  contributionAccounts: ContributionAccountInput[];
  deductions: DeductionLine[];
  /** Other pay / taxable benefits per check — required so no caller can
   *  quietly leave them out. */
  earnings: EarningLine[];
  taxBrackets: TaxBracketInput;
  limitsMap: Map<string, number>;
  limitsRecord: Record<string, number>;
  asOfDate: Date;
}

/**
 * Maps resolved job/salary/contribution/deduction values onto a PaycheckInput. A null
 * `bonusMultiplier` means unset and reads as 1×, not 0× (as in computeBonusGross).
 */
export function buildPaycheckInputForJob(
  job: JobForPaycheckInput,
  resolved: ResolvedPaycheckInputs,
): PaycheckInput {
  return {
    annualSalary: resolved.salary,
    payPeriod: job.payPeriod!,
    ...(job.salaryDivisor ? { salaryDivisor: job.salaryDivisor } : {}),
    payWeek: job.payWeek!,
    ...jobScheduleDates(job),
    supplementalTaxRate: requireLimit(
      resolved.limitsMap,
      "supplemental_tax_rate",
    ),
    supplementalMandatory: supplementalMandatoryOf(resolved.limitsMap),
    additionalFedWithholding: toNumber(
      job.additionalFedWithholding == null
        ? null
        : String(job.additionalFedWithholding),
    ),
    contributionAccounts: resolved.contributionAccounts,
    deductions: resolved.deductions,
    earnings: resolved.earnings,
    taxBrackets: resolved.taxBrackets,
    limits: resolved.limitsRecord,
    bonusPercent: toNumber(resolved.bonusTerms.bonusPercent),
    bonusMultiplier:
      resolved.bonusTerms.bonusMultiplier === null
        ? 1
        : toNumber(resolved.bonusTerms.bonusMultiplier),
    bonusOverride: resolved.bonusOverride,
    monthsInBonusYear: resolved.bonusTerms.monthsInBonusYear ?? 12,
    bonusMonth: job.bonusMonth ?? null,
    bonusDayOfMonth: job.bonusDayOfMonth ?? null,
    asOfDate: resolved.asOfDate,
  };
}

/** The year's mandatory supplemental rate and its threshold; null unless both are keyed. */
function supplementalMandatoryOf(
  limits: Map<string, number>,
): PaycheckInput["supplementalMandatory"] {
  const rate = limits.get("supplemental_mandatory_rate");
  const threshold = limits.get("supplemental_mandatory_threshold");
  return rate === undefined || threshold === undefined
    ? null
    : { rate, threshold };
}

/** A job's dates as the paycheck reads them: a known payday (its start when none is set), its
 *  start, and its last day on the pay calendar (payCalendarDayOf). */
export function jobScheduleDates(
  job: Pick<JobForPaycheckInput, "anchorPayDate" | "startDate" | "endDate">,
) {
  return {
    // `null` = no anchor, use the start date; `undefined` can't reach here (JobForPaycheckInput).
    anchorPayDate: new Date(job.anchorPayDate ?? job.startDate),
    startDate: new Date(job.startDate),
    endDate: job.endDate ? payCalendarDayOf(job.endDate) : null,
  };
}

/** A job's check basis in `asOfDate`'s year (checkBasis): its contribution accounts are built
 *  before its paycheck input. */
export function jobCheckBasis(
  job: Pick<
    JobForPaycheckInput,
    "payPeriod" | "salaryDivisor" | "anchorPayDate" | "startDate" | "endDate"
  >,
  asOfDate: Date,
) {
  return checkBasis({
    asOfDate,
    payPeriod: job.payPeriod!,
    anchorPayDate: jobScheduleDates(job).anchorPayDate,
    ...(job.salaryDivisor ? { salaryDivisor: job.salaryDivisor } : {}),
  });
}
