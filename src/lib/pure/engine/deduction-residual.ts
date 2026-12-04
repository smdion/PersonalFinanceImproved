/** The standard deduction's part a Pub 15-T withholding table leaves out. */

/** The part of the standard deduction the Pub 15-T table leaves out (Worksheet 1A
 *  line 1g): the deduction less the first taxed row's threshold, never below 0. */
export function deductionResidual(
  brackets: readonly { threshold: number; rate: number }[],
  standardDeduction: number,
): number {
  // No taxed row: the whole deduction is left out.
  const firstTaxed = brackets.find((b) => b.rate > 0);
  return Math.max(
    0,
    standardDeduction - (firstTaxed ? firstTaxed.threshold : 0),
  );
}
