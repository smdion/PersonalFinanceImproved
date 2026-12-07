/** A Contribution Profile's fields as a write sends them: no match below 0, since no employer
 *  pays a negative match, each number in range and each dollar amount in whole cents. The
 *  stored-JSON schemas still read any of them, so these are write-only. */
import { z } from "zod/v4";
import { isFraction, zDecimal, zMoneyNumber } from "@/lib/utils/zod-fields";
import { centsOf } from "@/lib/utils/math";
import {
  contribAccountActiveFieldsPatchSchema,
  contribAccountActiveFieldsSchema,
  contributionActiveFieldsSchema,
  deductionActiveFieldsSchema,
} from "./json-schemas";

const MATCH_BELOW_ZERO = "An employer match can't be below 0";
const OUT_OF_RANGE = "Too large for this field";

/** A match rate is a fraction (0.5 is 50%; 100 refuses nonsense); a cap, a
 *  share of pay, is a fraction (below 0 is refuseNegativeMatch's). A dollar
 *  figure or a contribution is held to a money column's range. */
const FIELD_FITS: Record<string, (n: number) => boolean> = {
  contributionValue: (n) => zMoneyNumber.safeParse(n).success,
  employerMatchValue: (n) => zMoneyNumber.safeParse(n).success,
  employerMatchRate: (n) => n <= 100,
  employerMaxMatchPct: (n) => n < 0 || isFraction(n),
  amountPerPeriod: (n) => zMoneyNumber.safeParse(n).success,
};

/** Each field an entry sends out of its range, refused at its path. */
function refuseOutOfRange(
  entry: Partial<Record<string, unknown>>,
  ctx: z.RefinementCtx,
) {
  for (const [field, fits] of Object.entries(FIELD_FITS)) {
    const sent = entry[field];
    if (sent === undefined || sent === null) continue;
    // Text that isn't a number is refused elsewhere; "Infinity" is out of range.
    const n = Number(sent);
    if (!Number.isNaN(n) && !(Number.isFinite(n) && fits(n)))
      ctx.addIssue({ code: "custom", message: OUT_OF_RANGE, path: [field] });
  }
}

/** A contribution account's match figure or rate, as a decimal string. */
export const zMatchFigure = zDecimal.refine((v) => Number(v) >= 0, {
  message: MATCH_BELOW_ZERO,
});

const MATCH_FIELDS = [
  "employerMatchValue",
  "employerMatchRate",
  "employerMaxMatchPct",
] as const;

/** Each match field a profile entry sets below 0, refused at its path. */
function refuseNegativeMatch(
  entry: Partial<Record<(typeof MATCH_FIELDS)[number], unknown>>,
  ctx: z.RefinementCtx,
) {
  for (const field of MATCH_FIELDS)
    if (Number(entry[field]) < 0)
      ctx.addIssue({
        code: "custom",
        message: MATCH_BELOW_ZERO,
        path: [field],
      });
}

/** An account entry's write checks: no negative match, each number in range. */
function refuseAccountEntry(
  entry: Partial<Record<string, unknown>>,
  ctx: z.RefinementCtx,
) {
  refuseNegativeMatch(entry, ctx);
  refuseOutOfRange(entry, ctx);
}

type AccountFields = z.output<typeof contribAccountActiveFieldsSchema>;

/** A dollar contribution (any method but a percent of salary) to whole cents (RULES § Pure
 *  Business Logic Boundary, rule 6); a percent keeps its digits. */
function dollarValueToCents(fields: AccountFields): AccountFields {
  const value = fields.contributionValue;
  if (value === undefined || fields.contributionMethod === "percent_of_salary")
    return fields;
  return { ...fields, contributionValue: centsOf(value) };
}

/** One account's active fields as a patch sends them. */
export const contributionAccountFieldsPatchWriteSchema =
  contribAccountActiveFieldsPatchSchema.superRefine(refuseAccountEntry);

/** One deduction's active fields as a write sends them, its amount to the cent. */
export const deductionActiveFieldsWriteSchema = deductionActiveFieldsSchema
  .superRefine(refuseOutOfRange)
  .transform((f) =>
    f.amountPerPeriod === undefined
      ? f
      : { ...f, amountPerPeriod: String(centsOf(f.amountPerPeriod)) },
  );

/** One account's active fields as a write stores them, its dollar value to the cent. */
export const contributionAccountFieldsWriteSchema =
  contribAccountActiveFieldsSchema.transform(dollarValueToCents);

/** A profile's active fields as a create or an update sends them. */
export const contributionActiveFieldsWriteSchema =
  contributionActiveFieldsSchema
    .unwrap()
    .extend({
      contributionAccounts: z
        .record(
          z.string(),
          contribAccountActiveFieldsSchema
            .superRefine(refuseAccountEntry)
            .transform(dollarValueToCents),
        )
        .default({}),
      deductions: z
        .record(z.string(), deductionActiveFieldsWriteSchema)
        .default({}),
    })
    .default({ contributionAccounts: {}, deductions: {} });
