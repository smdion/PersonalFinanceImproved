/** A year's extra payday (a 27th or 53rd check): past the checks its yearly money covers, a row
 *  in an IRS limit group takes nothing; any other row takes its usual amount. */
import type {
  ContributionAccountInput,
  ContributionCut,
  PaycheckInput,
} from "./paycheck.types";
import { getPeriodsPerYear } from "../../config/pay-periods";
import { checkWithholding } from "./check-withholding";
import { isPreTax, regularFicaExemptPerPeriod } from "./taxable-wages";

/** What a usual check deducts and withholds. */
export type CheckMoney = {
  preTax: number;
  postTax: number;
  ficaBase: number;
  federalTaxableGross: number;
  federalWithholding: number;
};

/** A check by its payday this year (1 = the year's first): the usual money, or with what it
 *  doesn't take (the cut): its own deductions, FICA base and withholding. */
export function checkMoneyFor(input: PaycheckInput, usual: CheckMoney) {
  const cutFor = extraCheckCuts(input.contributionAccounts);
  return (payday: number): CheckMoney & { cut?: ContributionCut } => {
    const cut = cutFor(payday);
    if (!cut) return usual;
    const federalTaxableGross = usual.federalTaxableGross + cut.preTax;
    return {
      preTax: usual.preTax - cut.preTax,
      postTax: usual.postTax - cut.postTax,
      ficaBase: usual.ficaBase + cut.ficaExempt,
      federalTaxableGross,
      federalWithholding: checkWithholding(
        input,
        federalTaxableGross,
        getPeriodsPerYear(input.payPeriod),
      ).federalWithholding,
      cut,
    };
  };
}

/** A job's checks by payday, in order: what each one doesn't take, or null when it takes every
 *  account's usual amount. Past its covered paydays (the periods the cap pass counts) a row in an
 *  IRS limit group takes nothing, so its FICA-exempt part is FICA wages on that check. */
function extraCheckCuts(accounts: readonly ContributionAccountInput[]) {
  return (payday: number): ContributionCut | null => {
    const cut: ContributionCut = { preTax: 0, postTax: 0, ficaExempt: 0 };
    for (const ca of accounts) {
      const extra = ca.extraCheck;
      if (!ca.isPayrollDeducted || !extra?.takesNothing) continue;
      if (payday <= extra.coveredChecks) continue;
      if (isPreTax(ca.taxTreatment)) cut.preTax += ca.perPeriodContribution;
      else cut.postTax += ca.perPeriodContribution;
      cut.ficaExempt += regularFicaExemptPerPeriod(ca, extra.coveredChecks);
    }
    return cut.preTax !== 0 || cut.postTax !== 0 || cut.ficaExempt !== 0
      ? cut
      : null;
  };
}
