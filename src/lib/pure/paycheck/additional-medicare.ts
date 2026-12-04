/** Additional Medicare: what an employer withholds (IRC 3102(f)) and what a return owes (IRC 3101(b)(2)). */
import type { TaxBracketInput } from "./paycheck.types";

/**
 * Additional Medicare a return owes: the rate on the household's combined Medicare wages
 * past its filing status's liability threshold.
 */
export function additionalMedicareOwed(
  terms: { rate: number; threshold: number },
  medicareWages: number,
): number {
  return Math.max(0, medicareWages - terms.threshold) * terms.rate;
}

/**
 * Additional Medicare withheld on `wages`: the rate on the part of them past the threshold,
 * where `wagesThrough` is this employer's Medicare wages this year, these included.
 */
export function additionalMedicareWithheld(
  rates: Pick<
    TaxBracketInput,
    "medicareAdditionalRate" | "medicareAdditionalThreshold"
  >,
  wages: number,
  wagesThrough: number,
): number {
  return (
    rates.medicareAdditionalRate *
    Math.max(
      0,
      Math.min(wages, wagesThrough - rates.medicareAdditionalThreshold),
    )
  );
}
