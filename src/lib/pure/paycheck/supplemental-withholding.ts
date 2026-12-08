/** Federal withholding on supplemental pay (a bonus): the flat rate, and the mandatory rate
 *  over the year's threshold. */
import type { PaycheckInput } from "./paycheck.types";

/** Federal withheld on a year's supplemental pay from one employer: the flat rate, and the
 *  mandatory rate on the part over its threshold (Treas. Reg. 31.3402(g)-1(a)(2)). */
export function supplementalWithholding(
  taxable: number,
  rates: Pick<PaycheckInput, "supplementalTaxRate" | "supplementalMandatory">,
): number {
  const mandatory = rates.supplementalMandatory;
  if (mandatory === null) return taxable * rates.supplementalTaxRate;
  const over = Math.max(0, taxable - mandatory.threshold);
  return (taxable - over) * rates.supplementalTaxRate + over * mandatory.rate;
}
