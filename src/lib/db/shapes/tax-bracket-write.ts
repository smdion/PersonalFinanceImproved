/** A withholding table as a save writes it: no row below 0, which no IRS table has.
 *  Stored rows keep `taxBracketsSchema`; a negative one stored before reads as 0%. */
import { z } from "zod/v4";

const atLeastZero = (field: string) =>
  z.number().min(0, `A withholding table's ${field} can't be below 0.`);

/** tax_brackets.brackets as saved: threshold, base and rate each 0 or more. */
export const taxBracketsWriteSchema = z.array(
  z.object({
    threshold: atLeastZero("threshold"),
    baseWithholding: atLeastZero("base withholding"),
    rate: atLeastZero("rate"),
  }),
);
