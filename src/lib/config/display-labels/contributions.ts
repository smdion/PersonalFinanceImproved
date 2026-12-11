// Contribution labels: view periods, methods, employer match, HSA coverage,
// unnamed brokerage contributions, the Roth IRA step and joint-account refusals.

import { HSA_FAMILY_COVERAGE, type RothIraStep } from "../enum-values";

/** A contribution view's period: its option label and an amount's suffix. */
export const CONTRIBUTION_PERIOD_TEXT = {
  paycheck: { label: "Per paycheck", suffix: "/paycheck" },
  monthly: { label: "Monthly", suffix: "/mo" },
  annual: { label: "Annual", suffix: "/yr" },
} as const;

export const CONTRIBUTION_METHOD_LABELS: Record<string, string> = {
  percent_of_salary: "% of Salary",
  fixed_per_period: "Fixed/Period",
  fixed_monthly: "Fixed/Month",
  fixed_annual: "Fixed/Year",
};

/** Shorter method labels used in the paycheck view. */
export const CONTRIBUTION_METHOD_LABELS_SHORT: Record<string, string> = {
  percent_of_salary: "% of salary",
  fixed_per_period: "$/period",
  fixed_monthly: "$/month",
  fixed_annual: "$/year",
};

export const EMPLOYER_MATCH_LABELS: Record<string, string> = {
  none: "No match",
  percent_of_contribution: "% of contribution",
  dollar_match: "$ match",
  fixed_annual: "Fixed annual",
};

/** A contribution card's no-match option: "not recognised" when the stored match
 *  type is outside the set (read as no match). */
export function noEmployerMatchLabel(
  row: { matchTypeUnrecognised?: true },
  matchedElsewhere: boolean,
): string {
  if (row.matchTypeUnrecognised) return "Match type not recognised";
  return matchedElsewhere ? "No match config of its own" : "No employer match";
}

/** Unit glyph for a match type's value field; null for "none". Display-only: never use it
 *  for %-to-decimal math. The cap check stays an inline `"percent_of_contribution"` test
 *  so a new type with a cap can't inherit its ×100/÷100 conversion. */
export const EMPLOYER_MATCH_VALUE_UNIT: Record<string, "%" | "$" | null> = {
  none: null,
  percent_of_contribution: "%",
  dollar_match: "$",
  fixed_annual: "$",
};

export const MATCH_TAX_LABELS: Record<string, string> = {
  pre_tax: "Traditional",
  tax_free: "Roth",
};

export const HSA_COVERAGE_LABELS: Record<string, string> = {
  self_only: "Self Only",
  family: "Family",
};

/** A tax type's label with the row's stored HSA coverage ("HSA · Family"), plus "(Family limit)"
 *  when its IRS limit is sized at Family though the row isn't (`limitCoverage`). */
export function withHsaCoverage(
  label: string,
  coverage: string | null,
  limitCoverage: string | null,
): string {
  const named = coverage ? HSA_COVERAGE_LABELS[coverage] : undefined;
  const own = named ? `${label} · ${named}` : label;
  return limitCoverage === HSA_FAMILY_COVERAGE &&
    coverage !== HSA_FAMILY_COVERAGE
    ? `${own} (${HSA_COVERAGE_LABELS[HSA_FAMILY_COVERAGE]} limit)`
    : own;
}

/** A brokerage contribution with no name of its own, by its stored parent. */
export const UNNAMED_BROKERAGE_LABEL = {
  retirement: "Retirement Brokerage",
  portfolio: "Long Term Brokerage",
} as const;

/** The Roth IRA advice's step in a few words: the dashboard line. */
export const ROTH_IRA_STEP_SHORT_LABELS: Record<RothIraStep, string> = {
  switchToDirect: "Switch to direct",
  switchToBackdoor: "Switch to backdoor",
  useBackdoor: "Use backdoor",
  keepDirect: "Keep direct",
  waitForFinalIncome: "Wait for final income",
};

/** When a year's money outside payroll (an IRA, an HSA funded directly) is
 *  allowed: up to the next spring's filing deadline (IRC 6072(a)). */
export const UNTIL_FILING_DEADLINE = "until the tax-filing deadline";

/** Why an account save's owner is refused: a joint account has no person, and an IRS limit is
 *  per person, so a type with one needs an owner. */
export const OWNERSHIP_REFUSED = {
  personId:
    "personId must be set for individual accounts and null for joint accounts",
  limitedType:
    "IRS contribution limits are per person — choose who owns this account.",
} as const;

/** Why a joint account with no job refuses a percent: it has no pay of its own. */
export const JOINT_PERCENT_REFUSED = {
  salary:
    "Joint accounts using percent-of-salary contributions must be linked to a specific job",
  match:
    "A joint account with no job has no pay to match a percent of: use a dollar match, or tie it to a job.",
} as const;

/** Why a joint account with no job refuses Payroll Deduction: it has no paycheck. */
export const JOINT_PAYROLL_REFUSED =
  'A joint account with no job has no paycheck to take it from: turn off "Payroll Deduction", or tie it to a job.';

/** The note on a stored joint account with no job set to Payroll Deduction:
 *  it reads as outside payroll. */
export function jointPayrollReadNote(account: string): string {
  return `${account} is a joint account with no job, saved with "Payroll Deduction" on. It has no paycheck, so its yearly contribution counts as paid outside payroll. Turn off "Payroll Deduction" on the Contributions page, or tie it to a job.`;
}

/** The note on an account set per paycheck that no single pay schedule applies to: it counts as $0. */
export function noPayScheduleNote(account: string): string {
  return `${account} is set per paycheck, but no single pay schedule applies to it. It has no current job, or its jobs pay on different schedules, so it counts as $0. Tie it to a current job, or set a monthly or yearly amount on the Contributions page.`;
}

/** The note on a person's account set as a percent with no job's pay this year: $0 this year. */
export function noSalaryNote(account: string): string {
  return `${account} is set as a percent of pay, but no current job's salary in the Salary Profile applies to it, so it counts as $0 this year. Tie it to a current job, give its job a salary in the Salary Profile, or set a dollar amount on the Contributions page.`;
}

/** The note on a percent match whose cap is saved above 100% of pay: it reads as no cap, and
 *  the stored cap is kept. */
export function matchCapAbovePayNote(
  account: string,
  profile: string,
  savedPercent: string,
): string {
  return `${account}'s employer match cap in the Contribution Profile "${profile}" is saved as ${savedPercent}%: it reads as no cap. Fix it on the Contributions page with that profile open.`;
}

/** The note on a stored joint account with no job set to a percent: it has no pay, so it counts as $0. */
export function jointPercentReadNote(account: string): string {
  return `${account} is a joint account with no job, saved as a percent of pay or with a match on a percent of its contribution. It has no pay of its own, so it counts as $0. Set a dollar amount on the Contributions page, or tie it to a job.`;
}
