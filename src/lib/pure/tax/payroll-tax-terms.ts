/** The payroll tax a projection's gap years take from pay, read from the tax data's limits. */
import type { ReturnFilingStatus } from "../../config/filing-status";
import { medicareLiabilityKey } from "../../config/tax-params";
import type { ProjectionInput } from "../engine/types";

/** Social Security and Medicare from the limits (`terms` undefined when any
 *  of their rows is missing); Additional Medicare at the filing status's
 *  liability threshold, left out with a warning when either row is missing. */
export function projectionPayrollTax(
  limits: Readonly<Record<string, number>>,
  filingStatus: ReturnFilingStatus,
): { terms: ProjectionInput["payrollTax"]; warnings: string[] } {
  const socialSecurityRate = limits.fica_ss_rate;
  const medicareRate = limits.fica_medicare_rate;
  const socialSecurityWageBase = limits.ss_wage_base;
  if (
    socialSecurityRate === undefined ||
    medicareRate === undefined ||
    socialSecurityWageBase === undefined
  )
    return { terms: undefined, warnings: [] };
  const rate = limits.fica_medicare_surtax_rate;
  const threshold = limits[medicareLiabilityKey(filingStatus)];
  const terms = { socialSecurityRate, medicareRate, socialSecurityWageBase };
  if (rate === undefined || threshold === undefined)
    return {
      terms,
      warnings: [
        "Your tax data has no Additional Medicare rate or liability threshold for this filing status, so gap years' take-home pay leaves it out.",
      ],
    };
  return {
    terms: { ...terms, additionalMedicare: { rate, threshold } },
    warnings: [],
  };
}
